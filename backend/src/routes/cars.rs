//! Voitures partagées : qui a pris quelle voiture, quand elle revient, réservations.

use axum::{
    Json, Router,
    extract::{Path, Query, State},
    http::StatusCode,
    routing::{get, post},
};
use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::FromRow;

use crate::{
    auth::{AdminUser, CurrentUser},
    error::{AppError, AppResult},
    state::AppState,
    push::{self, Payload},
    util::{log_activity, new_id, now, opt, required, valid_color},
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/cars", get(list_cars).post(create_car))
        .route("/cars/{id}", get(get_car).patch(update_car).delete(delete_car))
        .route("/cars/{id}/trips", get(car_trips))
        .route("/cars/{id}/take", post(take_car))
        .route("/cars/{id}/reserve", post(reserve_car))
        .route("/trips", get(list_trips))
        .route("/trips/{id}/start", post(start_trip))
        .route("/trips/{id}/return", post(return_trip))
        .route("/trips/{id}/cancel", post(cancel_trip))
}

#[derive(Serialize, FromRow, Clone)]
pub struct Car {
    pub id: String,
    pub name: String,
    pub plate: Option<String>,
    pub color: String,
    pub seats: Option<i64>,
    pub mileage: Option<i64>,
    pub notes: Option<String>,
    pub archived: bool,
    pub created_at: DateTime<Utc>,
    #[sqlx(default)]
    pub photo_at: Option<DateTime<Utc>>,
}

#[derive(Serialize, FromRow, Clone)]
pub struct Trip {
    pub id: String,
    pub car_id: String,
    pub car_name: String,
    pub car_color: String,
    pub user_id: String,
    pub user_name: String,
    pub user_color: String,
    pub status: String,
    pub start_at: DateTime<Utc>,
    pub end_at: Option<DateTime<Utc>>,
    pub returned_at: Option<DateTime<Utc>>,
    pub destination: Option<String>,
    pub note: Option<String>,
    pub km_start: Option<i64>,
    pub km_end: Option<i64>,
    pub fuel_low: bool,
}

macro_rules! trip_select {
    () => {
        "SELECT t.id, t.car_id, c.name AS car_name, c.color AS car_color, t.user_id,
    u.name AS user_name, u.color AS user_color, t.status, t.start_at, t.end_at, t.returned_at,
    t.destination, t.note, t.km_start, t.km_end, t.fuel_low
    FROM car_trips t JOIN cars c ON c.id = t.car_id JOIN users u ON u.id = t.user_id"
    };
}

#[derive(Serialize)]
pub struct CarWithStatus {
    #[serde(flatten)]
    pub car: Car,
    /// Trajet en cours (voiture sortie).
    pub current: Option<Trip>,
    /// Prochaines réservations.
    pub upcoming: Vec<Trip>,
    /// Dernier retour (pour savoir où/qui l'a utilisée en dernier, essence…).
    pub last: Option<Trip>,
}

async fn fetch_trip(s: &AppState, id: &str) -> AppResult<Trip> {
    sqlx::query_as(concat!(trip_select!(), " WHERE t.id = ?"))
        .bind(id)
        .fetch_optional(&s.db)
        .await?
        .ok_or_else(|| AppError::not_found("Trajet introuvable"))
}

async fn fetch_car(s: &AppState, id: &str) -> AppResult<Car> {
    sqlx::query_as("SELECT * FROM cars WHERE id = ?")
        .bind(id)
        .fetch_optional(&s.db)
        .await?
        .ok_or_else(|| AppError::not_found("Voiture introuvable"))
}

pub async fn car_status(s: &AppState, car: Car) -> AppResult<CarWithStatus> {
    let current: Option<Trip> =
        sqlx::query_as(concat!(trip_select!(), " WHERE t.car_id = ? AND t.status = 'ongoing' ORDER BY t.start_at DESC LIMIT 1"))
            .bind(&car.id)
            .fetch_optional(&s.db)
            .await?;
    let upcoming: Vec<Trip> = sqlx::query_as(concat!(trip_select!(), " WHERE t.car_id = ? AND t.status = 'planned' AND COALESCE(t.end_at, t.start_at) >= ?
         ORDER BY t.start_at LIMIT 5"))
    .bind(&car.id)
    .bind(now())
    .fetch_all(&s.db)
    .await?;
    let last: Option<Trip> =
        sqlx::query_as(concat!(trip_select!(), " WHERE t.car_id = ? AND t.status = 'done' ORDER BY t.returned_at DESC LIMIT 1"))
            .bind(&car.id)
            .fetch_optional(&s.db)
            .await?;
    Ok(CarWithStatus { car, current, upcoming, last })
}

#[derive(Deserialize)]
struct ListQuery {
    #[serde(default)]
    archived: bool,
}

async fn list_cars(State(s): State<AppState>, _u: CurrentUser, Query(q): Query<ListQuery>) -> AppResult<Json<Vec<CarWithStatus>>> {
    let cars: Vec<Car> = sqlx::query_as("SELECT * FROM cars WHERE archived = ? ORDER BY name")
        .bind(q.archived)
        .fetch_all(&s.db)
        .await?;
    let mut out = Vec::with_capacity(cars.len());
    for c in cars {
        out.push(car_status(&s, c).await?);
    }
    Ok(Json(out))
}

async fn get_car(State(s): State<AppState>, _u: CurrentUser, Path(id): Path<String>) -> AppResult<Json<CarWithStatus>> {
    let car = fetch_car(&s, &id).await?;
    Ok(Json(car_status(&s, car).await?))
}

#[derive(Deserialize)]
struct CarInput {
    name: Option<String>,
    plate: Option<String>,
    color: Option<String>,
    seats: Option<i64>,
    mileage: Option<i64>,
    notes: Option<String>,
    archived: Option<bool>,
}

async fn create_car(State(s): State<AppState>, u: CurrentUser, Json(b): Json<CarInput>) -> AppResult<Json<Car>> {
    let name = required(b.name.as_deref().unwrap_or(""), "nom", 60)?;
    let color = b.color.unwrap_or_else(|| "#64748b".into());
    crate::ensure!(valid_color(&color), "Couleur invalide");
    let id = new_id();
    sqlx::query(
        "INSERT INTO cars (id, name, plate, color, seats, mileage, notes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&name)
    .bind(opt(b.plate))
    .bind(&color)
    .bind(b.seats)
    .bind(b.mileage)
    .bind(opt(b.notes))
    .bind(now())
    .execute(&s.db)
    .await?;
    log_activity(&s.db, Some(&u.id), "car", &format!("a ajouté la voiture {name}"), Some(&id)).await;
    Ok(Json(fetch_car(&s, &id).await?))
}

async fn update_car(
    State(s): State<AppState>,
    _u: CurrentUser,
    Path(id): Path<String>,
    Json(b): Json<CarInput>,
) -> AppResult<Json<Car>> {
    let car = fetch_car(&s, &id).await?;
    let name = match b.name {
        Some(n) => required(&n, "nom", 60)?,
        None => car.name,
    };
    let color = b.color.unwrap_or(car.color);
    crate::ensure!(valid_color(&color), "Couleur invalide");
    sqlx::query("UPDATE cars SET name = ?, plate = ?, color = ?, seats = ?, mileage = ?, notes = ?, archived = ? WHERE id = ?")
        .bind(name)
        .bind(if b.plate.is_some() { opt(b.plate) } else { car.plate })
        .bind(color)
        .bind(b.seats.or(car.seats))
        .bind(b.mileage.or(car.mileage))
        .bind(if b.notes.is_some() { opt(b.notes) } else { car.notes })
        .bind(b.archived.unwrap_or(car.archived))
        .bind(&id)
        .execute(&s.db)
        .await?;
    Ok(Json(fetch_car(&s, &id).await?))
}

async fn delete_car(State(s): State<AppState>, AdminUser(u): AdminUser, Path(id): Path<String>) -> AppResult<StatusCode> {
    let car = fetch_car(&s, &id).await?;
    sqlx::query("DELETE FROM cars WHERE id = ?").bind(&id).execute(&s.db).await?;
    let _ = tokio::fs::remove_file(s.config.upload_dir.join("cars").join(&id)).await;
    log_activity(&s.db, Some(&u.id), "car", &format!("a supprimé la voiture {}", car.name), None).await;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
struct TripsQuery {
    from: Option<DateTime<Utc>>,
    to: Option<DateTime<Utc>>,
    limit: Option<i64>,
}

async fn car_trips(
    State(s): State<AppState>,
    _u: CurrentUser,
    Path(id): Path<String>,
    Query(q): Query<TripsQuery>,
) -> AppResult<Json<Vec<Trip>>> {
    Ok(Json(
        sqlx::query_as(concat!(trip_select!(), " WHERE t.car_id = ? ORDER BY t.start_at DESC LIMIT ?"))
            .bind(id)
            .bind(q.limit.unwrap_or(30).clamp(1, 200))
            .fetch_all(&s.db)
            .await?,
    ))
}

/// Trajets non annulés qui chevauchent [from, to] (pour le planning).
async fn list_trips(State(s): State<AppState>, _u: CurrentUser, Query(q): Query<TripsQuery>) -> AppResult<Json<Vec<Trip>>> {
    let from = q.from.unwrap_or_else(|| now() - Duration::days(7));
    let to = q.to.unwrap_or_else(|| now() + Duration::days(30));
    Ok(Json(
        sqlx::query_as(concat!(trip_select!(), " WHERE t.status != 'cancelled' AND t.start_at < ?
             AND COALESCE(t.returned_at, t.end_at, CASE WHEN t.status = 'ongoing' THEN ? ELSE t.start_at END) >= ?
             ORDER BY t.start_at"))
        .bind(to)
        .bind(now())
        .bind(from)
        .fetch_all(&s.db)
        .await?,
    ))
}

/// Réservations/trajets qui chevauchent la période demandée sur cette voiture.
async fn conflicts(s: &AppState, car_id: &str, start: DateTime<Utc>, end: DateTime<Utc>, except: Option<&str>) -> AppResult<Vec<Trip>> {
    // Un trajet en cours sans heure de retour bloque jusqu'à son retour : on le considère ouvert.
    Ok(sqlx::query_as(concat!(trip_select!(), " WHERE t.car_id = ? AND t.id != ? AND t.status IN ('planned', 'ongoing')
         AND t.start_at < ? AND (t.status = 'ongoing' OR COALESCE(t.end_at, t.start_at) > ?)"))
    .bind(car_id)
    .bind(except.unwrap_or(""))
    .bind(end)
    .bind(start)
    .fetch_all(&s.db)
    .await?)
}

fn conflict_error(c: &[Trip]) -> AppError {
    let who: Vec<String> = c
        .iter()
        .map(|t| {
            if t.status == "ongoing" {
                format!("{} l'a actuellement", t.user_name)
            } else {
                format!("{} l'a réservée", t.user_name)
            }
        })
        .collect();
    AppError::conflict(format!("Conflit : {}", who.join(", ")))
}

#[derive(Deserialize)]
struct TakeInput {
    until: Option<DateTime<Utc>>,
    destination: Option<String>,
    note: Option<String>,
    km_start: Option<i64>,
    /// Ignorer les conflits (ex. quelqu'un a oublié de la rendre).
    #[serde(default)]
    force: bool,
}

async fn take_car(
    State(s): State<AppState>,
    u: CurrentUser,
    Path(car_id): Path<String>,
    Json(b): Json<TakeInput>,
) -> AppResult<Json<Trip>> {
    let car = fetch_car(&s, &car_id).await?;
    crate::ensure!(!car.archived, "Cette voiture est archivée");
    let start = now();
    let end = b.until.unwrap_or(start + Duration::hours(2));
    crate::ensure!(end > start, "L'heure de retour doit être dans le futur");

    let found = conflicts(&s, &car_id, start, end, None).await?;
    // Ses propres réservations ne sont pas des conflits : la première qui commence bientôt est démarrée.
    let (mine, others): (Vec<Trip>, Vec<Trip>) = found.into_iter().partition(|t| t.user_id == u.id && t.status == "planned");
    if !others.is_empty() {
        if !b.force {
            return Err(conflict_error(&others));
        }
        // Prise « quand même » : prévenir ceux dont la réservation saute.
        let tz = s.config.timezone;
        for t in others.iter().filter(|t| t.status == "planned" && t.user_id != u.id) {
            push::notify(
                &s,
                vec![t.user_id.clone()],
                "car_conflict",
                Payload {
                    title: format!("🚗 {} a pris la {}", u.name, car.name),
                    body: format!("Tu l'avais réservée pour {}. Arrangez-vous ensemble !", t.start_at.with_timezone(&tz).format("%d/%m à %Hh%M")),
                    url: "/cars".into(),
                    tag: format!("car-{}", car.id),
                },
            );
        }
        for t in others.iter().filter(|t| t.status == "ongoing") {
            sqlx::query("UPDATE car_trips SET status = 'done', returned_at = ?, note = COALESCE(note || ' — ', '') || ? WHERE id = ?")
                .bind(now())
                .bind(format!("rendue automatiquement quand {} l'a prise", u.name))
                .bind(&t.id)
                .execute(&s.db)
                .await?;
        }
    }

    let km_start = b.km_start.or(car.mileage);
    let id = if let Some(r) = mine.first() {
        sqlx::query(
            "UPDATE car_trips SET status = 'ongoing', start_at = ?, end_at = ?, km_start = ?,
             destination = COALESCE(?, destination), note = COALESCE(?, note) WHERE id = ?",
        )
        .bind(start)
        .bind(b.until.or(r.end_at).unwrap_or(end))
        .bind(km_start)
        .bind(opt(b.destination))
        .bind(opt(b.note))
        .bind(&r.id)
        .execute(&s.db)
        .await?;
        r.id.clone()
    } else {
        let id = new_id();
        sqlx::query(
            "INSERT INTO car_trips (id, car_id, user_id, status, start_at, end_at, destination, note, km_start, created_at)
             VALUES (?, ?, ?, 'ongoing', ?, ?, ?, ?, ?, ?)",
        )
        .bind(&id)
        .bind(&car_id)
        .bind(&u.id)
        .bind(start)
        .bind(b.until)
        .bind(opt(b.destination))
        .bind(opt(b.note))
        .bind(km_start)
        .bind(now())
        .execute(&s.db)
        .await?;
        id
    };
    let trip = fetch_trip(&s, &id).await?;
    let dest = trip.destination.as_deref().map(|d| format!(" pour {d}")).unwrap_or_default();
    log_activity(&s.db, Some(&u.id), "car", &format!("a pris la {}{dest}", car.name), Some(&id)).await;
    Ok(Json(trip))
}

#[derive(Deserialize)]
struct ReserveInput {
    start_at: DateTime<Utc>,
    end_at: DateTime<Utc>,
    destination: Option<String>,
    note: Option<String>,
    #[serde(default)]
    force: bool,
}

async fn reserve_car(
    State(s): State<AppState>,
    u: CurrentUser,
    Path(car_id): Path<String>,
    Json(b): Json<ReserveInput>,
) -> AppResult<Json<Trip>> {
    let car = fetch_car(&s, &car_id).await?;
    crate::ensure!(!car.archived, "Cette voiture est archivée");
    crate::ensure!(b.end_at > b.start_at, "La fin doit être après le début");
    crate::ensure!(b.end_at > now(), "La réservation est dans le passé");
    crate::ensure!(b.end_at - b.start_at <= Duration::days(60), "Réservation trop longue (60 jours max)");
    let found = conflicts(&s, &car_id, b.start_at, b.end_at, None).await?;
    if !found.is_empty() && !b.force {
        return Err(conflict_error(&found));
    }
    let id = new_id();
    sqlx::query(
        "INSERT INTO car_trips (id, car_id, user_id, status, start_at, end_at, destination, note, created_at)
         VALUES (?, ?, ?, 'planned', ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&car_id)
    .bind(&u.id)
    .bind(b.start_at)
    .bind(b.end_at)
    .bind(opt(b.destination))
    .bind(opt(b.note))
    .bind(now())
    .execute(&s.db)
    .await?;
    let trip = fetch_trip(&s, &id).await?;
    let when = trip.start_at.with_timezone(&s.config.timezone).format("%d/%m à %Hh%M");
    log_activity(&s.db, Some(&u.id), "car", &format!("a réservé la {} le {when}", car.name), Some(&id)).await;
    Ok(Json(trip))
}

fn can_edit(u: &CurrentUser, t: &Trip) -> AppResult<()> {
    if t.user_id != u.id && !u.is_admin() {
        return Err(AppError::forbidden("Ce trajet appartient à quelqu'un d'autre"));
    }
    Ok(())
}

async fn start_trip(State(s): State<AppState>, u: CurrentUser, Path(id): Path<String>) -> AppResult<Json<Trip>> {
    let t = fetch_trip(&s, &id).await?;
    can_edit(&u, &t)?;
    crate::ensure!(t.status == "planned", "Ce trajet n'est pas une réservation");
    let busy = conflicts(&s, &t.car_id, now(), now() + Duration::minutes(1), Some(&id)).await?;
    if let Some(o) = busy.iter().find(|o| o.status == "ongoing") {
        return Err(AppError::conflict(format!("{} n'a pas encore rendu la voiture", o.user_name)));
    }
    let (mileage,): (Option<i64>,) = sqlx::query_as("SELECT mileage FROM cars WHERE id = ?").bind(&t.car_id).fetch_one(&s.db).await?;
    sqlx::query("UPDATE car_trips SET status = 'ongoing', start_at = ?, km_start = COALESCE(km_start, ?) WHERE id = ?")
        .bind(now())
        .bind(mileage)
        .bind(&id)
        .execute(&s.db)
        .await?;
    log_activity(&s.db, Some(&u.id), "car", &format!("a pris la {}", t.car_name), Some(&id)).await;
    Ok(Json(fetch_trip(&s, &id).await?))
}

#[derive(Deserialize)]
struct ReturnInput {
    km_end: Option<i64>,
    #[serde(default)]
    fuel_low: bool,
    note: Option<String>,
}

async fn return_trip(
    State(s): State<AppState>,
    u: CurrentUser,
    Path(id): Path<String>,
    Json(b): Json<ReturnInput>,
) -> AppResult<Json<Trip>> {
    let t = fetch_trip(&s, &id).await?;
    // N'importe qui peut "rendre" une voiture (ex. ramenée par quelqu'un d'autre).
    crate::ensure!(t.status == "ongoing", "Cette voiture n'est pas sortie");
    if let (Some(end), Some(start)) = (b.km_end, t.km_start) {
        crate::ensure!(end >= start, "Le kilométrage de retour est inférieur à celui du départ");
    }
    sqlx::query(
        "UPDATE car_trips SET status = 'done', returned_at = ?, km_end = ?, fuel_low = ?,
         note = CASE WHEN ? IS NULL THEN note ELSE COALESCE(note || ' — ', '') || ? END WHERE id = ?",
    )
    .bind(now())
    .bind(b.km_end)
    .bind(b.fuel_low)
    .bind(opt(b.note.clone()))
    .bind(opt(b.note))
    .bind(&id)
    .execute(&s.db)
    .await?;
    if let Some(km) = b.km_end {
        sqlx::query("UPDATE cars SET mileage = ? WHERE id = ?").bind(km).bind(&t.car_id).execute(&s.db).await?;
    }
    let fuel = if b.fuel_low { " (plus beaucoup d'essence ⛽)" } else { "" };
    log_activity(&s.db, Some(&u.id), "car", &format!("a rendu la {}{fuel}", t.car_name), Some(&id)).await;
    Ok(Json(fetch_trip(&s, &id).await?))
}

async fn cancel_trip(State(s): State<AppState>, u: CurrentUser, Path(id): Path<String>) -> AppResult<Json<Value>> {
    let t = fetch_trip(&s, &id).await?;
    can_edit(&u, &t)?;
    crate::ensure!(t.status == "planned", "Seule une réservation peut être annulée");
    sqlx::query("UPDATE car_trips SET status = 'cancelled' WHERE id = ?").bind(&id).execute(&s.db).await?;
    log_activity(&s.db, Some(&u.id), "car", &format!("a annulé sa réservation de la {}", t.car_name), Some(&id)).await;
    Ok(Json(json!({ "ok": true })))
}

/// Voitures non rendues 10 min après l'heure prévue : on prévient (une fois) celui qui l'a.
pub async fn notify_late_returns(s: &AppState) {
    let late: Vec<(String, String, String, DateTime<Utc>)> = match sqlx::query_as(
        "SELECT t.id, t.user_id, c.name, t.end_at FROM car_trips t JOIN cars c ON c.id = t.car_id
         WHERE t.status = 'ongoing' AND t.end_at IS NOT NULL AND t.end_at < ?",
    )
    .bind(now() - Duration::minutes(10))
    .fetch_all(&s.db)
    .await
    {
        Ok(r) => r,
        Err(e) => return tracing::warn!("retards voitures: {e}"),
    };
    for (trip_id, user_id, car, end_at) in late {
        // Clé incluant l'heure prévue : si le retour est repoussé puis encore dépassé, on prévient à nouveau.
        if push::once(s, &format!("late:{trip_id}:{}", end_at.timestamp())).await {
            let at = end_at.with_timezone(&s.config.timezone).format("%Hh%M");
            push::notify(
                s,
                vec![user_id],
                "car_late",
                Payload {
                    title: format!("🚗 La {car} n'est pas rendue"),
                    body: format!("Retour prévu à {at}. Pense à la marquer rendue dans l'appli."),
                    url: "/cars".into(),
                    tag: format!("late-{trip_id}"),
                },
            );
        }
    }
}
