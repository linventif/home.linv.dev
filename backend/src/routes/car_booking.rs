//! Attribution des voitures : toute décision est prise sous le même verrou d'écriture SQLite.

use super::*;
use crate::state::Db;
use sqlx::SqliteConnection;

#[derive(Serialize, FromRow, Clone)]
pub(super) struct CarTripReason {
    id: String,
    label: String,
    priority: String,
}

#[derive(Deserialize)]
pub(super) struct ReasonInput {
    label: Option<String>,
    priority: Option<String>,
}

pub(super) async fn list_reasons(State(s): State<AppState>, _u: CurrentUser) -> AppResult<Json<Vec<CarTripReason>>> {
    Ok(Json(sqlx::query_as("SELECT id, label, priority FROM car_trip_reasons ORDER BY CASE priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, label")
        .fetch_all(&s.db).await?))
}

pub(super) async fn update_reason(
    State(s): State<AppState>, AdminUser(_u): AdminUser, Path(id): Path<String>, Json(b): Json<ReasonInput>,
) -> AppResult<Json<CarTripReason>> {
    Ok(Json(change_reason(&s.db, &id, b).await?))
}

async fn change_reason(db: &Db, id: &str, b: ReasonInput) -> AppResult<CarTripReason> {
    let mut tx = db.begin_with("BEGIN IMMEDIATE").await?;
    let old: CarTripReason = sqlx::query_as("SELECT id, label, priority FROM car_trip_reasons WHERE id = ?")
        .bind(id).fetch_optional(&mut *tx).await?.ok_or_else(|| AppError::not_found("Motif introuvable"))?;
    let label = required(b.label.as_deref().unwrap_or(&old.label), "motif", 60)?;
    let priority = b.priority.unwrap_or(old.priority);
    crate::ensure!(["low", "normal", "high"].contains(&priority.as_str()), "Priorité invalide");
    sqlx::query("UPDATE car_trip_reasons SET label = ?, priority = ? WHERE id = ?")
        .bind(&label).bind(&priority).bind(id).execute(&mut *tx).await?;
    // Le classement s'applique aux réservations à venir ; l'historique reste celui du trajet.
    sqlx::query("UPDATE car_trips SET priority = ?, reason = CASE WHEN reason_id = 'other' THEN reason ELSE ? END WHERE reason_id = ? AND status = 'planned'")
        .bind(&priority).bind(&label).bind(id).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(CarTripReason { id: id.into(), label, priority })
}

#[derive(Serialize, FromRow)]
pub(super) struct CarNotification {
    id: String,
    trip_id: String,
    title: String,
    body: String,
    created_at: DateTime<Utc>,
    read_at: Option<DateTime<Utc>>,
}

pub(super) async fn list_notifications(State(s): State<AppState>, u: CurrentUser) -> AppResult<Json<Vec<CarNotification>>> {
    Ok(Json(sqlx::query_as("SELECT id, trip_id, title, body, created_at, read_at FROM car_notifications WHERE user_id = ? ORDER BY (read_at IS NULL) DESC, created_at DESC, id LIMIT 50")
        .bind(&u.id).fetch_all(&s.db).await?))
}

pub(super) async fn read_notification(State(s): State<AppState>, u: CurrentUser, Path(id): Path<String>) -> AppResult<StatusCode> {
    let result = sqlx::query("UPDATE car_notifications SET read_at = COALESCE(read_at, ?) WHERE id = ? AND user_id = ?")
        .bind(now()).bind(id).bind(&u.id).execute(&s.db).await?;
    if result.rows_affected() == 0 { return Err(AppError::not_found("Notification introuvable")); }
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Clone, Deserialize, Default)]
struct Details {
    reason_id: Option<String>,
    reason: Option<String>,
    #[serde(default)]
    public_transport_impossible: bool,
    destination: Option<String>,
    note: Option<String>,
}

struct Reason {
    id: String,
    label: String,
    priority: String,
    transport: bool,
}

impl Details {
    async fn resolve(&self, conn: &mut SqliteConnection) -> AppResult<Reason> {
        let id = self.reason_id.as_deref().filter(|id| !id.is_empty())
            .ok_or_else(|| AppError::bad_request("Choisis un motif pour utiliser la voiture"))?;
        let reason: CarTripReason = sqlx::query_as("SELECT id, label, priority FROM car_trip_reasons WHERE id = ?")
            .bind(id).fetch_optional(conn).await?.ok_or_else(|| AppError::bad_request("Motif inconnu"))?;
        let label = if id == "other" {
            required(self.reason.as_deref().unwrap_or(""), "motif", 160)?
        } else { reason.label };
        Ok(Reason { id: reason.id, label, priority: reason.priority, transport: self.public_transport_impossible })
    }
}

#[derive(Deserialize)]
pub(super) struct TakeInput {
    until: Option<DateTime<Utc>>,
    km_start: Option<i64>,
    #[serde(flatten)]
    details: Details,
}

#[derive(Deserialize)]
pub(super) struct ReserveInput {
    start_at: DateTime<Utc>,
    end_at: DateTime<Utc>,
    #[serde(flatten)]
    details: Details,
}

/// Cancelling someone else's booking has to be confirmed: the client asks again with `?replace=true`.
#[derive(Deserialize, Default)]
pub(super) struct Replace {
    #[serde(default)]
    replace: bool,
}

enum Request {
    Reserve(ReserveInput),
    Take(TakeInput),
    Start(String),
    /// New times and details of a booking, or of a trip in progress.
    Edit(String, ReserveInput),
}

#[derive(Debug)]
struct Notice {
    user_id: String,
    trip_id: String,
    title: String,
    body: String,
}

impl Notice {
    async fn save(&self, conn: &mut SqliteConnection) -> AppResult<()> {
        sqlx::query("INSERT INTO car_notifications (id, user_id, trip_id, title, body, created_at) VALUES (?, ?, ?, ?, ?, ?)")
            .bind(new_id()).bind(&self.user_id).bind(&self.trip_id).bind(&self.title).bind(&self.body).bind(now())
            .execute(conn).await?;
        Ok(())
    }
}

fn dispatch(s: &AppState, notices: Vec<Notice>) {
    for notice in notices {
        push::notify(s, vec![notice.user_id], "car_conflict", Payload {
            title: notice.title, body: notice.body,
            url: format!("/cars?trip={}", notice.trip_id), tag: format!("car-trip-{}", notice.trip_id),
        });
    }
}

pub(super) async fn take_car(State(s): State<AppState>, u: CurrentUser, Path(car_id): Path<String>, Query(q): Query<Replace>, Json(b): Json<TakeInput>) -> AppResult<Json<Trip>> {
    let (id, notices) = book(&s.db, &u, &car_id, Request::Take(b), q.replace, s.config.timezone).await?;
    dispatch(&s, notices);
    let trip = fetch_trip(&s, &id).await?;
    log_activity(&s.db, Some(&u.id), "car", &format!("a pris la {} pour {}", trip.car_name, trip.reason.as_deref().unwrap_or("un trajet")), Some(&id)).await;
    Ok(Json(trip))
}

pub(super) async fn reserve_car(State(s): State<AppState>, u: CurrentUser, Path(car_id): Path<String>, Query(q): Query<Replace>, Json(b): Json<ReserveInput>) -> AppResult<Json<Trip>> {
    let (id, notices) = book(&s.db, &u, &car_id, Request::Reserve(b), q.replace, s.config.timezone).await?;
    dispatch(&s, notices);
    let trip = fetch_trip(&s, &id).await?;
    let when = trip.start_at.with_timezone(&s.config.timezone).format("%d/%m à %Hh%M");
    log_activity(&s.db, Some(&u.id), "car", &format!("a réservé la {} le {when} pour {}", trip.car_name, trip.reason.as_deref().unwrap_or("un trajet")), Some(&id)).await;
    Ok(Json(trip))
}

pub(super) async fn start_trip(State(s): State<AppState>, u: CurrentUser, Path(id): Path<String>, Query(q): Query<Replace>) -> AppResult<Json<Trip>> {
    let (id, notices) = book(&s.db, &u, "", Request::Start(id), q.replace, s.config.timezone).await?;
    dispatch(&s, notices);
    let trip = fetch_trip(&s, &id).await?;
    log_activity(&s.db, Some(&u.id), "car", &format!("a pris la {}", trip.car_name), Some(&id)).await;
    Ok(Json(trip))
}

pub(super) async fn edit_trip(State(s): State<AppState>, u: CurrentUser, Path(id): Path<String>, Query(q): Query<Replace>, Json(b): Json<ReserveInput>) -> AppResult<Json<Trip>> {
    let (id, notices) = book(&s.db, &u, "", Request::Edit(id, b), q.replace, s.config.timezone).await?;
    dispatch(&s, notices);
    let trip = fetch_trip(&s, &id).await?;
    let when = trip.start_at.with_timezone(&s.config.timezone).format("%d/%m à %Hh%M");
    log_activity(&s.db, Some(&u.id), "car", &format!("a modifié une réservation de la {}, le {when}", trip.car_name), Some(&id)).await;
    Ok(Json(trip))
}

fn rank(priority: &str) -> u8 { match priority { "high" => 2, "normal" => 1, _ => 0 } }
fn priority_label(priority: &str) -> &'static str { match priority { "high" => "haute", "normal" => "normale", _ => "basse" } }

/// Les égalités complètes appartiennent à la réservation déjà enregistrée.
fn wins(reason: &Reason, created_at: DateTime<Utc>, existing: &Trip) -> bool {
    let candidate = (rank(&reason.priority), reason.transport);
    let incumbent = (rank(&existing.priority), existing.public_transport_impossible);
    candidate > incumbent || (candidate == incumbent && created_at < existing.created_at)
}

fn decision(reason: &Reason, existing: &Trip) -> &'static str {
    if rank(&reason.priority) != rank(&existing.priority) { "La priorité du motif départage les demandes." }
    else if reason.transport != existing.public_transport_impossible { "À priorité égale, les transports en commun impossibles départagent les demandes." }
    else { "À priorité et transports identiques, la première réservation est conservée." }
}

fn blocked(reason: &Reason, existing: &Trip) -> AppError {
    if existing.status == "ongoing" {
        return AppError::conflict(format!("{} utilise actuellement la {}. Un trajet en cours ne peut pas être remplacé.", existing.user_name, existing.car_name));
    }
    AppError::conflict(format!("{} conserve sa réservation de la {} pour {} (priorité {}{}). {}",
        existing.user_name, existing.car_name, existing.reason.as_deref().unwrap_or("motif non renseigné"),
        priority_label(&existing.priority), if existing.public_transport_impossible { ", transports en commun impossibles" } else { "" },
        decision(reason, existing)))
}

/// Names whoever would lose their booking, and when.
fn must_confirm(car: &str, others: &[&Trip], tz: chrono_tz::Tz) -> AppError {
    let list: Vec<String> = others.iter().map(|trip| format!("{} a réservé la {car} le {} pour {}.", trip.user_name,
        trip.start_at.with_timezone(&tz).format("%d/%m à %Hh%M"), trip.reason.as_deref().unwrap_or("un trajet"))).collect();
    AppError::conflict(format!("{} Ta demande passe avant : cette réservation sera annulée, avec une notification.", list.join(" "))).with_code("confirm_replace")
}

async fn conflicts(conn: &mut SqliteConnection, car_id: &str, start: DateTime<Utc>, end: DateTime<Utc>, except: &str, at: DateTime<Utc>) -> AppResult<Vec<Trip>> {
    // Un retour prévu dépassé ou absent reste ouvert jusqu'au retour réel.
    Ok(sqlx::query_as(concat!(trip_select!(), " WHERE t.car_id = ? AND t.id != ? AND t.status IN ('planned', 'ongoing')
        AND t.start_at < ? AND (COALESCE(t.end_at, t.start_at) > ? OR (t.status = 'ongoing' AND (t.end_at IS NULL OR t.end_at <= ?)))
        ORDER BY t.created_at, t.id"))
        .bind(car_id).bind(except).bind(end).bind(start).bind(at).fetch_all(conn).await?)
}

async fn book(db: &Db, u: &CurrentUser, car_id: &str, request: Request, replace: bool, tz: chrono_tz::Tz) -> AppResult<(String, Vec<Notice>)> {
    let mut tx = db.begin_with("BEGIN IMMEDIATE").await?;
    let at = now();
    let mut reuse: Option<Trip> = None;
    let mut editing = false;
    let (car_id, start, end, declared_end, details, km_start, ongoing) = match request {
        Request::Reserve(b) => {
            crate::ensure!(b.end_at > b.start_at, "La fin doit être après le début");
            crate::ensure!(b.end_at > at, "La réservation est dans le passé");
            (car_id.to_string(), b.start_at, b.end_at, Some(b.end_at), b.details, None, false)
        }
        Request::Take(b) => {
            let end = b.until.unwrap_or(at + Duration::hours(2));
            crate::ensure!(end > at, "L'heure de retour doit être dans le futur");
            reuse = sqlx::query_as(concat!(trip_select!(), " WHERE t.car_id = ? AND t.user_id = ? AND t.status = 'planned' AND t.start_at < ? AND t.end_at > ? ORDER BY t.start_at, t.created_at LIMIT 1"))
                .bind(car_id).bind(&u.id).bind(end).bind(at).fetch_optional(&mut *tx).await?;
            let declared_end = b.until.or_else(|| reuse.as_ref().and_then(|trip| trip.end_at));
            (car_id.to_string(), at, declared_end.unwrap_or(end), declared_end, b.details, b.km_start, true)
        }
        Request::Start(id) => {
            let trip: Trip = sqlx::query_as(concat!(trip_select!(), " WHERE t.id = ?"))
                .bind(&id).fetch_optional(&mut *tx).await?.ok_or_else(|| AppError::not_found("Trajet introuvable"))?;
            can_edit(u, &trip)?;
            crate::ensure!(trip.status == "planned", "Ce trajet n'est pas une réservation");
            crate::ensure!(trip.reason_id.is_some(), "Indique un motif en utilisant « Je la prends » sur la fiche voiture");
            let end = trip.end_at.unwrap_or(at + Duration::hours(2));
            let declared_end = trip.end_at;
            crate::ensure!(end > at, "Cette réservation est terminée : crée un nouveau trajet");
            let details = Details { reason_id: trip.reason_id.clone(), reason: trip.reason.clone(),
                public_transport_impossible: trip.public_transport_impossible, destination: trip.destination.clone(), note: None };
            let car_id = trip.car_id.clone();
            let km = trip.km_start;
            reuse = Some(trip);
            (car_id, at, end, declared_end, details, km, true)
        }
        Request::Edit(id, b) => {
            let trip: Trip = sqlx::query_as(concat!(trip_select!(), " WHERE t.id = ?"))
                .bind(&id).fetch_optional(&mut *tx).await?.ok_or_else(|| AppError::not_found("Trajet introuvable"))?;
            can_edit(u, &trip)?;
            let ongoing = trip.status == "ongoing";
            crate::ensure!(ongoing || trip.status == "planned", "Ce trajet est terminé, il ne se modifie plus");
            crate::ensure!(b.end_at > b.start_at, "La fin doit être après le début");
            crate::ensure!(b.end_at > at, "L'heure de retour doit être dans le futur");
            crate::ensure!(!ongoing || b.start_at <= at, "La voiture est déjà partie : le départ ne peut pas être dans le futur");
            let (car_id, km) = (trip.car_id.clone(), trip.km_start);
            editing = true;
            reuse = Some(trip);
            (car_id, b.start_at, b.end_at, Some(b.end_at), b.details, km, ongoing)
        }
    };
    crate::util::check_dates([&start, &end])?;
    crate::ensure!(end - start <= Duration::days(60), "Trajet trop long (60 jours max)");
    let car: Car = sqlx::query_as("SELECT * FROM cars WHERE id = ?").bind(&car_id)
        .fetch_optional(&mut *tx).await?.ok_or_else(|| AppError::not_found("Voiture introuvable"))?;
    crate::ensure!(!car.archived, "Cette voiture est archivée");
    let reason = details.resolve(&mut tx).await?;
    let id = reuse.as_ref().map(|trip| trip.id.clone()).unwrap_or_else(new_id);
    let (owner_id, owner_name) = reuse.as_ref().map_or((&u.id, &u.name), |trip| (&trip.user_id, &trip.user_name));
    // Moving to other times is a new request: it never beats somebody who was already there.
    let created_at = reuse.as_ref().filter(|_| !editing).map(|trip| trip.created_at).unwrap_or(at);
    let found = conflicts(&mut tx, &car_id, start, end, &id, at).await?;
    // Vérifier TOUS les conflits avant de modifier le moindre trajet ou notification.
    for existing in &found {
        if editing && existing.user_id == *owner_id {
            return Err(AppError::conflict("Une autre de tes réservations tombe au même moment. Modifie-la ou annule-la avant de continuer."));
        }
        if existing.status == "ongoing" || !wins(&reason, created_at, existing) {
            return Err(blocked(&reason, existing));
        }
        if existing.user_id == *owner_id && !(start <= existing.start_at && existing.end_at.is_some_and(|end_at| end_at <= end)) {
            return Err(AppError::conflict("Tu as déjà une réservation qui chevauche ce trajet. Consulte-la ou annule-la avant de continuer."));
        }
    }
    let others: Vec<&Trip> = found.iter().filter(|existing| existing.user_id != *owner_id).collect();
    if !replace && !others.is_empty() {
        return Err(must_confirm(&car.name, &others, tz));
    }
    let status = if ongoing { "ongoing" } else { "planned" };
    if editing {
        sqlx::query("UPDATE car_trips SET start_at = ?, end_at = ?, reason_id = ?, reason = ?, priority = ?, public_transport_impossible = ?, destination = ?, note = ? WHERE id = ?")
            .bind(start).bind(end).bind(&reason.id).bind(&reason.label).bind(&reason.priority).bind(reason.transport)
            .bind(opt(details.destination)).bind(opt(details.note)).bind(&id).execute(&mut *tx).await?;
    } else if reuse.is_some() {
        sqlx::query("UPDATE car_trips SET status = ?, start_at = ?, end_at = ?, km_start = ?, reason_id = ?, reason = ?, priority = ?, public_transport_impossible = ?, destination = COALESCE(?, destination), note = COALESCE(?, note) WHERE id = ?")
            .bind(status).bind(start).bind(declared_end).bind(km_start.or(car.mileage)).bind(&reason.id).bind(&reason.label).bind(&reason.priority)
            .bind(reason.transport).bind(opt(details.destination)).bind(opt(details.note)).bind(&id).execute(&mut *tx).await?;
    } else {
        sqlx::query("INSERT INTO car_trips (id, car_id, user_id, status, start_at, end_at, destination, note, km_start, reason_id, reason, priority, public_transport_impossible, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
            .bind(&id).bind(&car_id).bind(&u.id).bind(status).bind(start).bind(declared_end).bind(opt(details.destination)).bind(opt(details.note))
            .bind(if ongoing { km_start.or(car.mileage) } else { None }).bind(&reason.id).bind(&reason.label).bind(&reason.priority)
            .bind(reason.transport).bind(at).execute(&mut *tx).await?;
    }
    if ongoing && !editing {
        // Unplugged to leave.
        set_charge(&mut tx, &car_id, None).await?;
    }
    let mut notices = Vec::new();
    if editing && *owner_id != u.id {
        let local = |date: DateTime<Utc>| date.with_timezone(&tz).format("%d/%m à %Hh%M").to_string();
        let body = format!("{} a modifié ta réservation de la {} : du {} au {}.", u.name, car.name, local(start), local(end));
        let notice = Notice { user_id: owner_id.clone(), trip_id: id.clone(), title: "🚗 Réservation modifiée".into(), body };
        notice.save(&mut tx).await?;
        notices.push(notice);
    }
    for existing in found {
        let body = format!("Ta réservation de la {} le {} est remplacée par {} pour {} (priorité {}{}). {}",
            car.name, existing.start_at.with_timezone(&tz).format("%d/%m à %Hh%M"), owner_name, reason.label,
            priority_label(&reason.priority), if reason.transport { ", transports en commun impossibles" } else { "" }, decision(&reason, &existing));
        sqlx::query("UPDATE car_trips SET status = 'cancelled', cancellation_reason = ?, superseded_by = ? WHERE id = ?")
            .bind(&body).bind(&id).bind(&existing.id).execute(&mut *tx).await?;
        if existing.user_id != *owner_id {
            let notice = Notice { user_id: existing.user_id, trip_id: existing.id, title: format!("🚗 Réservation de la {} remplacée", car.name), body };
            notice.save(&mut tx).await?;
            notices.push(notice);
        }
    }
    tx.commit().await?;
    Ok((id, notices))
}

pub(super) async fn cancel_trip(State(s): State<AppState>, u: CurrentUser, Path(id): Path<String>) -> AppResult<Json<Value>> {
    let notices = cancel(&s.db, &u, &id).await?;
    dispatch(&s, notices);
    log_activity(&s.db, Some(&u.id), "car", "a annulé une réservation de voiture", Some(&id)).await;
    Ok(Json(json!({ "ok": true })))
}

async fn cancel(db: &Db, u: &CurrentUser, id: &str) -> AppResult<Vec<Notice>> {
    let mut tx = db.begin_with("BEGIN IMMEDIATE").await?;
    let trip: Trip = sqlx::query_as(concat!(trip_select!(), " WHERE t.id = ?"))
        .bind(id).fetch_optional(&mut *tx).await?.ok_or_else(|| AppError::not_found("Trajet introuvable"))?;
    can_edit(u, &trip)?;
    crate::ensure!(trip.status == "planned", "Seule une réservation peut être annulée");
    let body = format!("Réservation de la {} annulée par {}.", trip.car_name, u.name);
    sqlx::query("UPDATE car_trips SET status = 'cancelled', cancellation_reason = ? WHERE id = ?")
        .bind(&body).bind(id).execute(&mut *tx).await?;
    let mut notices = Vec::new();
    if trip.user_id != u.id {
        let notice = Notice { user_id: trip.user_id, trip_id: id.into(), title: "🚗 Réservation annulée".into(), body };
        notice.save(&mut tx).await?;
        notices.push(notice);
    }
    tx.commit().await?;
    Ok(notices)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn actor(id: &str) -> CurrentUser {
        CurrentUser { id: id.into(), username: id.into(), email: None, name: id.into(), color: "#64748b".into(),
            role: "member".into(), group: "family".into(), session: None, active_at: None }
    }

    async fn database() -> Db {
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        sqlx::migrate!("./migrations").run(&db).await.unwrap();
        seed(&db).await;
        db
    }

    async fn seed(db: &Db) {
        for id in ["alice", "bob", "charlie"] {
            sqlx::query("INSERT INTO users (id, username, name, calendar_token, created_at) VALUES (?1, ?1, ?1, ?1, ?2)")
                .bind(id).bind(now()).execute(db).await.unwrap();
        }
        sqlx::query("INSERT INTO cars (id, name, mileage, created_at) VALUES ('byd', 'BYD', 100, ?)")
            .bind(now()).execute(db).await.unwrap();
    }

    fn details(reason: &str, transport: bool) -> Details {
        Details { reason_id: Some(reason.into()), public_transport_impossible: transport, ..Details::default() }
    }

    fn reserve(start: DateTime<Utc>, end: DateTime<Utc>, reason: &str, transport: bool) -> Request {
        Request::Reserve(ReserveInput { start_at: start, end_at: end, details: details(reason, transport) })
    }

    #[tokio::test]
    async fn replacing_someone_else_needs_a_confirmation() {
        let db = database().await;
        let start = now() + Duration::days(1);
        let end = start + Duration::hours(2);
        let (old, _) = book(&db, &actor("alice"), "byd", reserve(start, end, "sport", false), true, chrono_tz::Europe::Paris).await.unwrap();
        let error = book(&db, &actor("bob"), "byd", reserve(start, end, "work", false), false, chrono_tz::Europe::Paris).await.unwrap_err();
        assert_eq!((error.status, error.code), (StatusCode::CONFLICT, Some("confirm_replace")));
        assert!(error.message.contains("alice"));
        assert_eq!(row(&db, &old).await.status, "planned");
        // Losing the arbitration is still a plain refusal, and one's own bookings need no confirmation.
        assert_eq!(book(&db, &actor("bob"), "byd", reserve(start, end, "leisure", false), false, chrono_tz::Europe::Paris).await.unwrap_err().code, None);
        assert!(book(&db, &actor("alice"), "byd", reserve(start, end, "work", false), false, chrono_tz::Europe::Paris).await.is_ok());
    }

    async fn row(db: &Db, id: &str) -> Trip {
        sqlx::query_as(concat!(trip_select!(), " WHERE t.id = ?")).bind(id).fetch_one(db).await.unwrap()
    }

    async fn count(db: &Db) -> (i64, i64) {
        let (planned,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM car_trips WHERE status = 'planned'").fetch_one(db).await.unwrap();
        let (notices,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM car_notifications").fetch_one(db).await.unwrap();
        (planned, notices)
    }

    #[tokio::test]
    async fn a_booking_can_change_its_times_without_taking_someones_place() {
        let db = database().await;
        let tz = chrono_tz::Europe::Paris;
        let (alice, bob) = (actor("alice"), actor("bob"));
        let start = now() + Duration::days(1);
        let hour = |n: i64| start + Duration::hours(n);
        let edit = |id: &str, from: i64, to: i64, reason: &str| Request::Edit(id.into(), ReserveInput { start_at: hour(from), end_at: hour(to), details: details(reason, false) });
        let (mine, _) = book(&db, &alice, "byd", reserve(hour(0), hour(2), "sport", false), false, tz).await.unwrap();
        let (other, _) = book(&db, &bob, "byd", reserve(hour(4), hour(6), "sport", false), false, tz).await.unwrap();

        let (id, notices) = book(&db, &alice, "", edit(&mine, 1, 4, "sport"), false, tz).await.unwrap();
        let moved = row(&db, &mine).await;
        assert_eq!((id, notices.len(), moved.status.as_str()), (mine.clone(), 0, "planned"));
        assert_eq!((moved.start_at, moved.end_at, moved.km_start), (hour(1), Some(hour(4)), None));

        // Alice booked first, but Bob was at that time first.
        assert_eq!(book(&db, &alice, "", edit(&mine, 3, 5, "sport"), true, tz).await.unwrap_err().code, None);
        // A stronger reason still asks before cancelling somebody.
        assert_eq!(book(&db, &alice, "", edit(&mine, 3, 5, "work"), false, tz).await.unwrap_err().code, Some("confirm_replace"));
        assert_eq!(row(&db, &mine).await.start_at, hour(1));
        // Nobody edits somebody else's, and one's own bookings never overlap.
        assert!(book(&db, &bob, "", edit(&mine, 1, 2, "sport"), true, tz).await.is_err());
        let (second, _) = book(&db, &alice, "byd", reserve(hour(8), hour(9), "sport", false), false, tz).await.unwrap();
        assert!(book(&db, &alice, "", edit(&second, 2, 9, "work"), true, tz).await.is_err());
        assert_eq!(row(&db, &other).await.status, "planned");

        // An admin can, and the person is told.
        let mut admin = actor("charlie");
        admin.role = "admin".into();
        let (_, notices) = book(&db, &admin, "", edit(&mine, 0, 1, "sport"), false, tz).await.unwrap();
        assert_eq!((notices.len(), notices[0].user_id.as_str()), (1, "alice"));
    }

    #[tokio::test]
    async fn a_trip_in_progress_only_changes_its_return() {
        let db = database().await;
        let tz = chrono_tz::Europe::Paris;
        let alice = actor("alice");
        let take = Request::Take(TakeInput { until: Some(now() + Duration::hours(1)), km_start: None, details: details("work", false) });
        let (id, _) = book(&db, &alice, "byd", take, false, tz).await.unwrap();
        let before = row(&db, &id).await;
        let edit = |start: DateTime<Utc>, end: DateTime<Utc>| Request::Edit(id.clone(), ReserveInput { start_at: start, end_at: end, details: details("work", false) });
        assert!(book(&db, &alice, "", edit(now() + Duration::hours(1), now() + Duration::hours(2)), false, tz).await.is_err());
        assert!(book(&db, &alice, "", edit(before.start_at, now() - Duration::minutes(1)), false, tz).await.is_err());
        let late = now() + Duration::hours(5);
        book(&db, &alice, "", edit(before.start_at, late), false, tz).await.unwrap();
        let after = row(&db, &id).await;
        assert_eq!((after.status.as_str(), after.start_at, after.end_at, after.km_start), ("ongoing", before.start_at, Some(late), before.km_start));
        sqlx::query("UPDATE car_trips SET status = 'done', returned_at = ?").bind(now()).execute(&db).await.unwrap();
        assert!(book(&db, &alice, "", edit(before.start_at, late), false, tz).await.is_err());
    }

    #[tokio::test]
    async fn a_valid_reason_is_required_and_the_server_assigns_its_priority() {
        let db = database().await;
        let start = now() + Duration::days(1);
        for value in [json!({}), json!({ "reason_id": "missing" }), json!({ "reason_id": "other" }), json!({ "reason_id": "other", "reason": "  " })] {
            let details: Details = serde_json::from_value(value).unwrap();
            let input = Request::Reserve(ReserveInput { start_at: start, end_at: start + Duration::hours(1), details });
            assert_eq!(book(&db, &actor("alice"), "byd", input, true, chrono_tz::Europe::Paris).await.unwrap_err().status, StatusCode::BAD_REQUEST);
        }
        assert_eq!(count(&db).await, (0, 0));
        let input: ReserveInput = serde_json::from_value(json!({ "start_at": start, "end_at": start + Duration::hours(1), "reason_id": "sport", "priority": "high" })).unwrap();
        let (id, _) = book(&db, &actor("alice"), "byd", Request::Reserve(input), true, chrono_tz::Europe::Paris).await.unwrap();
        let trip = row(&db, &id).await;
        assert_eq!(trip.priority, "low");
        assert_eq!(trip.reason.as_deref(), Some("Sport"));
        let mut custom = details("other", false);
        custom.reason = Some("  Déposer un colis  ".into());
        let input = Request::Reserve(ReserveInput { start_at: start + Duration::hours(1), end_at: start + Duration::hours(2), details: custom });
        let (id, _) = book(&db, &actor("alice"), "byd", input, true, chrono_tz::Europe::Paris).await.unwrap();
        assert_eq!(row(&db, &id).await.reason.as_deref(), Some("Déposer un colis"));
    }

    #[tokio::test]
    async fn motive_priority_then_transport_then_first_reservation_decide() {
        for (old_reason, old_transport, new_reason, new_transport, should_win) in [
            ("sport", true, "work", false, true),
            ("work", false, "sport", true, false),
            ("work", false, "appointment", true, true),
            ("work", true, "appointment", false, false),
            ("work", false, "appointment", false, false),
            ("work", true, "appointment", true, false),
        ] {
            let db = database().await;
            let start = now() + Duration::days(1);
            let end = start + Duration::hours(1);
            let (old_id, _) = book(&db, &actor("alice"), "byd", reserve(start, end, old_reason, old_transport), true, chrono_tz::Europe::Paris).await.unwrap();
            let result = book(&db, &actor("bob"), "byd", reserve(start, end, new_reason, new_transport), true, chrono_tz::Europe::Paris).await;
            assert_eq!(result.is_ok(), should_win, "{old_reason}/{old_transport} vs {new_reason}/{new_transport}");
            if should_win {
                let (new_id, notices) = result.unwrap();
                let old = row(&db, &old_id).await;
                assert_eq!(old.status, "cancelled");
                assert_eq!(old.superseded_by.as_deref(), Some(new_id.as_str()));
                assert!(old.cancellation_reason.unwrap().contains("bob"));
                assert_eq!(notices.len(), 1);
                assert_eq!(notices[0].user_id, "alice");
                assert_eq!(notices[0].trip_id, old_id);
                assert_eq!(count(&db).await, (1, 1));
            } else {
                assert_eq!(result.unwrap_err().status, StatusCode::CONFLICT);
                assert_eq!(row(&db, &old_id).await.status, "planned");
                assert_eq!(count(&db).await, (1, 0));
            }
        }
    }

    #[tokio::test]
    async fn a_single_blocking_conflict_leaves_all_reservations_and_notices_unchanged() {
        let db = database().await;
        let start = now() + Duration::days(1);
        let (low, _) = book(&db, &actor("alice"), "byd", reserve(start, start + Duration::hours(1), "sport", false), true, chrono_tz::Europe::Paris).await.unwrap();
        let (high, _) = book(&db, &actor("charlie"), "byd", reserve(start + Duration::hours(2), start + Duration::hours(3), "work", false), true, chrono_tz::Europe::Paris).await.unwrap();
        let error = book(&db, &actor("bob"), "byd", reserve(start, start + Duration::hours(3), "shopping", true), true, chrono_tz::Europe::Paris).await.unwrap_err();
        assert_eq!(error.status, StatusCode::CONFLICT);
        assert_eq!(row(&db, &low).await.status, "planned");
        assert_eq!(row(&db, &high).await.status, "planned");
        assert_eq!(count(&db).await, (2, 0));
    }

    #[tokio::test]
    async fn replacement_and_durable_notification_commit_or_roll_back_together() {
        let db = database().await;
        let start = now() + Duration::days(1);
        let end = start + Duration::hours(1);
        let (old, _) = book(&db, &actor("alice"), "byd", reserve(start, end, "sport", false), true, chrono_tz::Europe::Paris).await.unwrap();
        sqlx::raw_sql("CREATE TRIGGER refuse_car_notice BEFORE INSERT ON car_notifications BEGIN SELECT RAISE(ABORT, 'test rollback'); END;").execute(&db).await.unwrap();
        assert!(book(&db, &actor("bob"), "byd", reserve(start, end, "work", false), true, chrono_tz::Europe::Paris).await.is_err());
        assert_eq!(row(&db, &old).await.status, "planned");
        assert_eq!(count(&db).await, (1, 0));
        sqlx::query("DROP TRIGGER refuse_car_notice").execute(&db).await.unwrap();
        let (_, notices) = book(&db, &actor("bob"), "byd", reserve(start, end, "work", false), true, chrono_tz::Europe::Paris).await.unwrap();
        assert_eq!(count(&db).await, (1, 1));
        let (uid, trip_id, title, body): (String, String, String, String) = sqlx::query_as("SELECT user_id, trip_id, title, body FROM car_notifications").fetch_one(&db).await.unwrap();
        assert_eq!(uid, "alice");
        assert_eq!(trip_id, old);
        assert_eq!(title, notices[0].title);
        assert_eq!(body, notices[0].body);
    }

    #[tokio::test]
    async fn take_and_start_follow_priority_and_never_preempt_an_ongoing_trip() {
        let db = database().await;
        let at = now();
        let (planned, _) = book(&db, &actor("alice"), "byd", reserve(at + Duration::minutes(30), at + Duration::hours(1), "sport", false), true, chrono_tz::Europe::Paris).await.unwrap();
        let (taken, notices) = book(&db, &actor("bob"), "byd", Request::Take(TakeInput { until: Some(at + Duration::hours(2)), km_start: None, details: details("work", false) }), true, chrono_tz::Europe::Paris).await.unwrap();
        assert_eq!(row(&db, &planned).await.status, "cancelled");
        assert_eq!(row(&db, &taken).await.status, "ongoing");
        assert_eq!(notices.len(), 1);
        let error = book(&db, &actor("charlie"), "byd", Request::Take(TakeInput { until: Some(at + Duration::hours(1)), km_start: None, details: details("work", true) }), true, chrono_tz::Europe::Paris).await.unwrap_err();
        assert_eq!(error.status, StatusCode::CONFLICT);
        assert!(error.message.contains("en cours"));
        assert_eq!(row(&db, &taken).await.status, "ongoing");
        // Le trajet en cours se termine avant cette réservation : elle reste possible.
        let (future, _) = book(&db, &actor("alice"), "byd", reserve(at + Duration::hours(3), at + Duration::hours(4), "work", true), true, chrono_tz::Europe::Paris).await.unwrap();
        let error = book(&db, &actor("alice"), "", Request::Start(future.clone()), true, chrono_tz::Europe::Paris).await.unwrap_err();
        assert_eq!(error.status, StatusCode::CONFLICT);
        assert_eq!(row(&db, &future).await.status, "planned");
    }

    #[tokio::test]
    async fn starting_early_arbitrates_the_whole_new_interval_and_reuses_the_reservation() {
        let db = database().await;
        let at = now();
        let (early, _) = book(&db, &actor("alice"), "byd", reserve(at + Duration::minutes(30), at + Duration::hours(1), "sport", false), true, chrono_tz::Europe::Paris).await.unwrap();
        let (later, _) = book(&db, &actor("bob"), "byd", reserve(at + Duration::hours(2), at + Duration::hours(3), "work", false), true, chrono_tz::Europe::Paris).await.unwrap();
        let (started, notices) = book(&db, &actor("bob"), "", Request::Start(later.clone()), true, chrono_tz::Europe::Paris).await.unwrap();
        assert_eq!(started, later);
        assert_eq!(row(&db, &started).await.status, "ongoing");
        assert_eq!(row(&db, &early).await.status, "cancelled");
        assert_eq!(notices.len(), 1);
    }

    #[tokio::test]
    async fn taking_without_a_return_time_does_not_invent_one_and_preserves_a_reused_booking_time() {
        let db = database().await;
        let (id, _) = book(&db, &actor("alice"), "byd", Request::Take(TakeInput { until: None, km_start: None, details: details("work", false) }), true, chrono_tz::Europe::Paris).await.unwrap();
        assert!(row(&db, &id).await.end_at.is_none());
        let tomorrow = now() + Duration::days(1);
        assert_eq!(book(&db, &actor("bob"), "byd", reserve(tomorrow, tomorrow + Duration::hours(1), "work", true), true, chrono_tz::Europe::Paris).await.unwrap_err().status, StatusCode::CONFLICT);

        let db = database().await;
        let at = now();
        let end = at + Duration::hours(1);
        let (reserved, _) = book(&db, &actor("alice"), "byd", reserve(at + Duration::minutes(15), end, "work", false), true, chrono_tz::Europe::Paris).await.unwrap();
        let (taken, _) = book(&db, &actor("alice"), "byd", Request::Take(TakeInput { until: None, km_start: None, details: details("work", false) }), true, chrono_tz::Europe::Paris).await.unwrap();
        assert_eq!(reserved, taken);
        assert_eq!(row(&db, &taken).await.end_at, Some(end));
    }

    #[tokio::test]
    async fn old_force_flags_cannot_override_a_higher_priority_reservation() {
        let db = database().await;
        let start = now() + Duration::minutes(10);
        let end = start + Duration::hours(1);
        let (winner, _) = book(&db, &actor("alice"), "byd", reserve(start, end, "work", false), true, chrono_tz::Europe::Paris).await.unwrap();
        let request: ReserveInput = serde_json::from_value(json!({ "start_at": start, "end_at": end, "reason_id": "sport", "force": true })).unwrap();
        assert_eq!(book(&db, &actor("bob"), "byd", Request::Reserve(request), true, chrono_tz::Europe::Paris).await.unwrap_err().status, StatusCode::CONFLICT);
        let request: TakeInput = serde_json::from_value(json!({ "until": end, "reason_id": "sport", "force": true })).unwrap();
        assert_eq!(book(&db, &actor("bob"), "byd", Request::Take(request), true, chrono_tz::Europe::Paris).await.unwrap_err().status, StatusCode::CONFLICT);
        assert_eq!(row(&db, &winner).await.status, "planned");
        assert_eq!(count(&db).await, (1, 0));
    }

    #[tokio::test]
    async fn changing_a_motive_updates_future_priorities_but_preserves_history() {
        let db = database().await;
        let start = now() + Duration::days(1);
        let (planned, _) = book(&db, &actor("alice"), "byd", reserve(start, start + Duration::hours(1), "sport", false), true, chrono_tz::Europe::Paris).await.unwrap();
        let (historical, _) = book(&db, &actor("alice"), "byd", reserve(start + Duration::hours(2), start + Duration::hours(3), "sport", false), true, chrono_tz::Europe::Paris).await.unwrap();
        sqlx::query("UPDATE car_trips SET status = 'done' WHERE id = ?").bind(&historical).execute(&db).await.unwrap();
        change_reason(&db, "sport", ReasonInput { label: Some("Entraînement".into()), priority: Some("high".into()) }).await.unwrap();
        let next = row(&db, &planned).await;
        assert_eq!(next.priority, "high");
        assert_eq!(next.reason.as_deref(), Some("Entraînement"));
        let old = row(&db, &historical).await;
        assert_eq!(old.priority, "low");
        assert_eq!(old.reason.as_deref(), Some("Sport"));
        assert!(change_reason(&db, "sport", ReasonInput { label: None, priority: Some("urgent".into()) }).await.is_err());
        assert_eq!(row(&db, &planned).await.priority, "high");
    }

    #[tokio::test]
    async fn simultaneous_requests_cannot_both_reserve_the_same_car() {
        let dir = std::env::temp_dir().join(format!("home-car-booking-{}", new_id()));
        std::fs::create_dir_all(&dir).unwrap();
        let options = sqlx::sqlite::SqliteConnectOptions::new().filename(dir.join("test.db")).create_if_missing(true)
            .foreign_keys(true).journal_mode(sqlx::sqlite::SqliteJournalMode::Wal).busy_timeout(std::time::Duration::from_secs(5));
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(4).connect_with(options).await.unwrap();
        sqlx::migrate!("./migrations").run(&db).await.unwrap();
        seed(&db).await;
        let start = now() + Duration::days(1);
        let end = start + Duration::hours(1);
        let alice = actor("alice");
        let bob = actor("bob");
        let (a, b) = tokio::join!(
            book(&db, &alice, "byd", reserve(start, end, "work", false), true, chrono_tz::Europe::Paris),
            book(&db, &bob, "byd", reserve(start, end, "work", false), true, chrono_tz::Europe::Paris),
        );
        assert_eq!(usize::from(a.is_ok()) + usize::from(b.is_ok()), 1);
        assert_eq!(count(&db).await, (1, 0));
        db.close().await;
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[tokio::test]
    async fn migration_keeps_legacy_reason_and_transport_information_unknown() {
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        for migration in sqlx::migrate!("./migrations").iter().filter(|migration| migration.version < 11) {
            sqlx::raw_sql(migration.sql.clone()).execute(&db).await.unwrap();
        }
        seed(&db).await;
        sqlx::query("INSERT INTO car_trips (id, car_id, user_id, status, start_at, end_at, destination, created_at) VALUES ('legacy', 'byd', 'alice', 'planned', ?1, ?2, 'Ancienne destination', ?1)")
            .bind(now() + Duration::days(1)).bind(now() + Duration::days(1) + Duration::hours(1)).execute(&db).await.unwrap();
        for migration in sqlx::migrate!("./migrations").iter().filter(|migration| migration.version >= 11) {
            sqlx::raw_sql(migration.sql.clone()).execute(&db).await.unwrap();
        }
        let old = row(&db, "legacy").await;
        assert!(old.reason.is_none());
        assert!(old.reason_id.is_none());
        assert_eq!(old.priority, "normal");
        assert!(!old.public_transport_impossible);
        assert_eq!(old.destination.as_deref(), Some("Ancienne destination"));
        assert!(book(&db, &actor("alice"), "", Request::Start("legacy".into()), true, chrono_tz::Europe::Paris).await.is_err());
        sqlx::query("UPDATE cars SET charge = 'charging', charge_at = ?").bind(now()).execute(&db).await.unwrap();
        let (id, _) = book(&db, &actor("alice"), "byd", Request::Take(TakeInput { until: Some(old.end_at.unwrap()), km_start: None, details: details("work", false) }), true, chrono_tz::Europe::Paris).await.unwrap();
        assert_eq!(id, "legacy");
        assert_eq!(row(&db, &id).await.reason.as_deref(), Some("Travail"));
        let plugs: Vec<(String, Option<String>)> = sqlx::query_as("SELECT id, charge FROM cars").fetch_all(&db).await.unwrap();
        for (car, charge) in plugs {
            assert_eq!(charge.is_none(), car == "byd", "only the car that leaves is unplugged");
        }
    }
}
