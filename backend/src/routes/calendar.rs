//! Agenda commun : événements de chacun, récurrences simples, calendriers externes importés (ICS)
//! et flux ICS exporté (abonnable depuis Google Agenda / le calendrier du téléphone).

use axum::{
    Json, Router,
    extract::{Path, Query, State},
    http::{StatusCode, header},
    response::IntoResponse,
    routing::{get, patch, post},
};
use chrono::{DateTime, Datelike, Duration, Months, Utc};
use serde::{Deserialize, Serialize};
use sqlx::FromRow;

use crate::{
    auth::CurrentUser,
    error::{AppError, AppResult},
    ics,
    net,
    state::AppState,
    push::{self, Payload},
    util::{check_dates, log_activity, new_id, now, opt, required, sensible},
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/events", get(list_events).post(create_event))
        .route("/events/{id}", patch(update_event).delete(delete_event))
        .route("/calendar/feeds", get(list_feeds).post(create_feed))
        .route("/calendar/feeds/{id}", axum::routing::delete(delete_feed))
        .route("/calendar/feeds/{id}/sync", post(sync_feed_route))
}

/// Route publique (authentifiée par le jeton dans l'URL) pour l'abonnement ICS.
pub fn public_router() -> Router<AppState> {
    Router::new().route("/calendar/ics/{token}", get(export_ics))
}

pub const CATEGORIES: &[&str] = &["work", "school", "sport", "health", "personal", "family", "travel", "other"];
const RECURRENCES: &[&str] = &["daily", "weekly", "biweekly", "monthly"];

#[derive(Serialize, FromRow, Clone)]
pub struct EventRow {
    pub id: String,
    pub user_id: String,
    pub user_name: String,
    pub user_color: String,
    pub title: String,
    pub description: Option<String>,
    pub location: Option<String>,
    pub category: String,
    pub start_at: DateTime<Utc>,
    pub end_at: DateTime<Utc>,
    pub all_day: bool,
    pub private: bool,
    pub recurrence: Option<String>,
    pub recurrence_until: Option<DateTime<Utc>>,
    pub feed_id: Option<String>,
}

/// Occurrence d'un événement dans la fenêtre demandée.
#[derive(Serialize, Clone)]
pub struct Occurrence {
    #[serde(flatten)]
    pub event: EventRow,
    /// Clé unique de l'occurrence (`id` + début), pour les listes côté client.
    pub key: String,
    pub occurrence_start: DateTime<Utc>,
    pub occurrence_end: DateTime<Utc>,
    pub editable: bool,
}

macro_rules! event_select {
    () => {
        "SELECT e.id, e.user_id, u.name AS user_name, u.color AS user_color, e.title, e.description,
    e.location, e.category, e.start_at, e.end_at, e.all_day, e.private, e.recurrence, e.recurrence_until, e.feed_id
    FROM events e JOIN users u ON u.id = e.user_id"
    };
}

/// Toutes les occurrences qui chevauchent [from, to], récurrences développées dans le fuseau de la maison.
pub async fn occurrences(
    s: &AppState,
    viewer: Option<&CurrentUser>,
    from: DateTime<Utc>,
    to: DateTime<Utc>,
    user_filter: Option<&str>,
) -> AppResult<Vec<Occurrence>> {
    let rows: Vec<EventRow> = sqlx::query_as(concat!(event_select!(), " WHERE (?1 IS NULL OR e.user_id = ?1) AND e.start_at < ?2 AND (
            (e.recurrence IS NULL AND e.end_at > ?3)
            OR (e.recurrence IS NOT NULL AND (e.recurrence_until IS NULL OR e.recurrence_until >= ?3)))
         ORDER BY e.start_at"))
    .bind(user_filter)
    .bind(to)
    .bind(from)
    .fetch_all(&s.db)
    .await?;

    let tz = s.config.timezone;
    let mut out = Vec::new();
    for mut ev in rows {
        if !sensible(&ev.start_at) || !sensible(&ev.end_at) {
            continue;
        }
        let editable = viewer.is_some_and(|v| check_editable(v, &ev).is_ok());
        if ev.private && viewer.is_none_or(|v| v.id != ev.user_id) {
            ev.title = "Occupé".into();
            ev.description = None;
            ev.location = None;
        }
        let duration = ev.end_at - ev.start_at;
        let mut push = |start: DateTime<Utc>| {
            out.push(Occurrence {
                key: format!("{}:{}", ev.id, start.timestamp()),
                occurrence_start: start,
                occurrence_end: start + duration,
                event: ev.clone(),
                editable,
            });
        };
        match ev.recurrence.as_deref() {
            None => push(ev.start_at),
            Some(rule) => {
                // On avance en heure locale pour garder la même heure à travers les changements d'heure.
                let local = ev.start_at.with_timezone(&tz).naive_local();
                let until = ev.recurrence_until.map_or(to, |u| u.min(to));
                for i in 0..2000u32 {
                    let next = match rule {
                        "daily" => local + Duration::days(i.into()),
                        "weekly" => local + Duration::weeks(i.into()),
                        "biweekly" => local + Duration::weeks(2 * i64::from(i)),
                        "monthly" => match local.checked_add_months(Months::new(i)) {
                            // 31 → mois plus court : on saute ce mois plutôt que de décaler la date.
                            Some(d) if d.day() == local.day() => d,
                            Some(_) => continue,
                            None => break,
                        },
                        _ => break,
                    };
                    let Some(start) = next.and_local_timezone(tz).earliest().map(|d| d.with_timezone(&Utc)) else {
                        continue;
                    };
                    if start > until || start >= to {
                        break;
                    }
                    if start + duration > from {
                        push(start);
                    }
                }
            }
        }
    }
    out.sort_by_key(|o| o.occurrence_start);
    Ok(out)
}

#[derive(Deserialize)]
struct RangeQuery {
    from: DateTime<Utc>,
    to: DateTime<Utc>,
    user_id: Option<String>,
}

async fn list_events(State(s): State<AppState>, u: CurrentUser, Query(q): Query<RangeQuery>) -> AppResult<Json<Vec<Occurrence>>> {
    check_dates([&q.from, &q.to])?;
    crate::ensure!(q.to > q.from, "Période invalide");
    crate::ensure!(q.to - q.from <= Duration::days(400), "Période trop longue");
    Ok(Json(occurrences(&s, Some(&u), q.from, q.to, q.user_id.as_deref()).await?))
}

#[derive(Deserialize)]
struct EventInput {
    title: Option<String>,
    description: Option<String>,
    location: Option<String>,
    category: Option<String>,
    start_at: Option<DateTime<Utc>>,
    end_at: Option<DateTime<Utc>>,
    all_day: Option<bool>,
    private: Option<bool>,
    /// `""` pour retirer la récurrence.
    recurrence: Option<String>,
    recurrence_until: Option<DateTime<Utc>>,
    /// Créer l'événement pour un autre membre (ex. un parent qui saisit le planning d'un enfant).
    user_id: Option<String>,
}

struct Validated {
    title: String,
    category: String,
    start: DateTime<Utc>,
    end: DateTime<Utc>,
    recurrence: Option<String>,
}

fn validate(title: &str, category: &str, start: DateTime<Utc>, end: DateTime<Utc>, recurrence: Option<String>) -> AppResult<Validated> {
    let title = required(title, "titre", 120)?;
    check_dates([&start, &end])?;
    crate::ensure!(CATEGORIES.contains(&category), "Catégorie inconnue");
    crate::ensure!(end > start, "La fin doit être après le début");
    crate::ensure!(end - start <= Duration::days(60), "Événement trop long (60 jours max)");
    let recurrence = recurrence.filter(|r| !r.is_empty());
    if let Some(r) = &recurrence {
        crate::ensure!(RECURRENCES.contains(&r.as_str()), "Récurrence inconnue");
    }
    Ok(Validated { title, category: category.to_string(), start, end, recurrence })
}

async fn fetch_event(s: &AppState, id: &str) -> AppResult<EventRow> {
    sqlx::query_as(concat!(event_select!(), " WHERE e.id = ?"))
        .bind(id)
        .fetch_optional(&s.db)
        .await?
        .ok_or_else(|| AppError::not_found("Événement introuvable"))
}

async fn create_event(State(s): State<AppState>, u: CurrentUser, Json(b): Json<EventInput>) -> AppResult<Json<EventRow>> {
    let owner = b.user_id.clone().unwrap_or_else(|| u.id.clone());
    check_dates(&b.recurrence_until)?;
    if owner != u.id {
        crate::ensure!(u.group == "family", "Tu peux seulement ajouter tes propres événements");
        let exists: Option<(String,)> = sqlx::query_as("SELECT id FROM users WHERE id = ?").bind(&owner).fetch_optional(&s.db).await?;
        crate::ensure!(exists.is_some(), "Membre inconnu");
    }
    let (Some(start), Some(end)) = (b.start_at, b.end_at) else {
        return Err(AppError::bad_request("Début et fin requis"));
    };
    let v = validate(
        b.title.as_deref().unwrap_or(""),
        b.category.as_deref().unwrap_or("personal"),
        start,
        end,
        b.recurrence,
    )?;
    let id = new_id();
    sqlx::query(
        "INSERT INTO events (id, user_id, title, description, location, category, start_at, end_at, all_day, private,
           recurrence, recurrence_until, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&owner)
    .bind(&v.title)
    .bind(opt(b.description))
    .bind(opt(b.location))
    .bind(&v.category)
    .bind(v.start)
    .bind(v.end)
    .bind(b.all_day.unwrap_or(false))
    .bind(b.private.unwrap_or(false))
    .bind(&v.recurrence)
    .bind(b.recurrence_until)
    .bind(now())
    .bind(now())
    .execute(&s.db)
    .await?;
    if !b.private.unwrap_or(false) {
        log_activity(&s.db, Some(&u.id), "event", &format!("a ajouté « {} » à l'agenda", v.title), Some(&id)).await;
    }
    Ok(Json(fetch_event(&s, &id).await?))
}

fn check_editable(u: &CurrentUser, e: &EventRow) -> AppResult<()> {
    if e.feed_id.is_some() {
        return Err(AppError::forbidden("Événement importé : modifie-le dans son calendrier d'origine"));
    }
    // What is private stays so for the admin too, who only sees « Occupé ».
    if e.user_id != u.id && (e.private || !u.is_admin()) {
        return Err(AppError::forbidden("Cet événement appartient à quelqu'un d'autre"));
    }
    Ok(())
}

async fn update_event(
    State(s): State<AppState>,
    u: CurrentUser,
    Path(id): Path<String>,
    Json(b): Json<EventInput>,
) -> AppResult<Json<EventRow>> {
    let e = fetch_event(&s, &id).await?;
    check_editable(&u, &e)?;
    check_dates(&b.recurrence_until)?;
    let v = validate(
        b.title.as_deref().unwrap_or(&e.title),
        b.category.as_deref().unwrap_or(&e.category),
        b.start_at.unwrap_or(e.start_at),
        b.end_at.unwrap_or(e.end_at),
        b.recurrence.or(e.recurrence),
    )?;
    sqlx::query(
        "UPDATE events SET title = ?, description = ?, location = ?, category = ?, start_at = ?, end_at = ?, all_day = ?,
           private = ?, recurrence = ?, recurrence_until = ?, updated_at = ? WHERE id = ?",
    )
    .bind(&v.title)
    .bind(if b.description.is_some() { opt(b.description) } else { e.description })
    .bind(if b.location.is_some() { opt(b.location) } else { e.location })
    .bind(&v.category)
    .bind(v.start)
    .bind(v.end)
    .bind(b.all_day.unwrap_or(e.all_day))
    .bind(b.private.unwrap_or(e.private))
    .bind(&v.recurrence)
    .bind(if v.recurrence.is_some() { b.recurrence_until.or(e.recurrence_until) } else { None })
    .bind(now())
    .bind(&id)
    .execute(&s.db)
    .await?;
    Ok(Json(fetch_event(&s, &id).await?))
}

async fn delete_event(State(s): State<AppState>, u: CurrentUser, Path(id): Path<String>) -> AppResult<StatusCode> {
    let e = fetch_event(&s, &id).await?;
    check_editable(&u, &e)?;
    sqlx::query("DELETE FROM events WHERE id = ?").bind(&id).execute(&s.db).await?;
    Ok(StatusCode::NO_CONTENT)
}

// --- Calendriers externes -----------------------------------------------------------------

#[derive(Serialize, FromRow)]
pub struct Feed {
    pub id: String,
    pub user_id: String,
    pub name: String,
    pub url: String,
    pub category: String,
    pub last_sync_at: Option<DateTime<Utc>>,
    pub last_error: Option<String>,
}

async fn list_feeds(State(s): State<AppState>, u: CurrentUser) -> AppResult<Json<Vec<Feed>>> {
    Ok(Json(
        sqlx::query_as("SELECT id, user_id, name, url, category, last_sync_at, last_error FROM calendar_feeds WHERE user_id = ? ORDER BY name")
            .bind(&u.id)
            .fetch_all(&s.db)
            .await?,
    ))
}

#[derive(Deserialize)]
struct FeedInput {
    name: String,
    url: String,
    category: Option<String>,
}

const MAX_FEEDS: i64 = 10;
const MAX_FEED_BYTES: usize = 10 * 1024 * 1024;

async fn create_feed(State(s): State<AppState>, u: CurrentUser, Json(b): Json<FeedInput>) -> AppResult<Json<Feed>> {
    let name = required(&b.name, "nom", 60)?;
    // Les liens "webcal://" sont des liens https déguisés.
    let raw = b.url.trim().replacen("webcal://", "https://", 1);
    let url: url::Url = raw.parse().map_err(|_| AppError::bad_request("Lien invalide"))?;
    crate::ensure!(net::may_reach(&url) && raw.len() <= 2000, "Seuls les liens vers internet (https://…) sont acceptés");
    let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM calendar_feeds WHERE user_id = ?").bind(&u.id).fetch_one(&s.db).await?;
    crate::ensure!(count < MAX_FEEDS, format!("{MAX_FEEDS} calendriers au maximum : retires-en un d'abord"));
    let category = b.category.unwrap_or_else(|| "work".into());
    crate::ensure!(CATEGORIES.contains(&category.as_str()), "Catégorie inconnue");
    let id = new_id();
    sqlx::query("INSERT INTO calendar_feeds (id, user_id, name, url, category, created_at) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(&id)
        .bind(&u.id)
        .bind(&name)
        .bind(url.as_str())
        .bind(&category)
        .bind(now())
        .execute(&s.db)
        .await?;
    // Première synchro immédiate pour remonter tout de suite une URL fausse.
    let _ = sync_feed(&s, &id).await;
    log_activity(&s.db, Some(&u.id), "event", &format!("a connecté son agenda « {name} »"), Some(&id)).await;
    let feed = sqlx::query_as("SELECT id, user_id, name, url, category, last_sync_at, last_error FROM calendar_feeds WHERE id = ?")
        .bind(&id)
        .fetch_one(&s.db)
        .await?;
    Ok(Json(feed))
}

async fn owned_feed(s: &AppState, u: &CurrentUser, id: &str) -> AppResult<()> {
    let owner: Option<(String,)> = sqlx::query_as("SELECT user_id FROM calendar_feeds WHERE id = ?").bind(id).fetch_optional(&s.db).await?;
    match owner {
        Some((o,)) if o == u.id || u.is_admin() => Ok(()),
        Some(_) => Err(AppError::forbidden("Calendrier d'un autre membre")),
        None => Err(AppError::not_found("Calendrier introuvable")),
    }
}

async fn delete_feed(State(s): State<AppState>, u: CurrentUser, Path(id): Path<String>) -> AppResult<StatusCode> {
    owned_feed(&s, &u, &id).await?;
    sqlx::query("DELETE FROM events WHERE feed_id = ?").bind(&id).execute(&s.db).await?;
    sqlx::query("DELETE FROM calendar_feeds WHERE id = ?").bind(&id).execute(&s.db).await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn sync_feed_route(State(s): State<AppState>, u: CurrentUser, Path(id): Path<String>) -> AppResult<Json<serde_json::Value>> {
    owned_feed(&s, &u, &id).await?;
    match sync_feed(&s, &id).await {
        Ok(n) => Ok(Json(serde_json::json!({ "ok": true, "events": n }))),
        Err(e) => Err(AppError::new(StatusCode::BAD_GATEWAY, format!("Synchronisation impossible : {e}"))),
    }
}

/// Télécharge un flux ICS et remplace ses événements (fenêtre : -30 j / +180 j).
pub async fn sync_feed(s: &AppState, id: &str) -> anyhow::Result<usize> {
    let (user_id, url, category): (String, String, String) =
        sqlx::query_as("SELECT user_id, url, category FROM calendar_feeds WHERE id = ?").bind(id).fetch_one(&s.db).await?;
    let result: anyhow::Result<Vec<ics::ImportedEvent>> = async {
        let url: url::Url = url.parse()?;
        anyhow::ensure!(net::may_reach(&url), "ce lien ne mène pas à internet");
        // The link is a secret, and why a connection failed says what is on the network: neither goes further.
        let resp = s.outside.get(url).send().await.map_err(|e| {
            tracing::info!(feed = %id, "calendrier injoignable: {:#}", anyhow::Error::from(e.without_url()));
            anyhow::anyhow!("ce lien ne répond pas")
        })?;
        anyhow::ensure!(resp.status().is_success(), "ce site a répondu « {} »", resp.status().as_u16());
        let bytes = net::read_limited(resp, MAX_FEED_BYTES).await?;
        let tz = s.config.timezone;
        let read = tokio::task::spawn_blocking(move || {
            let body = String::from_utf8_lossy(&bytes);
            anyhow::ensure!(body.contains("BEGIN:VCALENDAR"), "ce lien ne renvoie pas un calendrier ICS");
            ics::parse_ics(&body, tz, now() - Duration::days(30), now() + Duration::days(180))
        });
        read.await.map_err(|_| anyhow::anyhow!("ce calendrier est illisible"))?
    }
    .await;

    match result {
        Err(e) => {
            sqlx::query("UPDATE calendar_feeds SET last_error = ?, last_sync_at = ? WHERE id = ?")
                .bind(e.to_string())
                .bind(now())
                .bind(id)
                .execute(&s.db)
                .await?;
            Err(e)
        }
        Ok(events) => {
            let mut tx = s.db.begin().await?;
            sqlx::query("DELETE FROM events WHERE feed_id = ?").bind(id).execute(&mut *tx).await?;
            for e in events.iter().take(5000) {
                sqlx::query(
                    "INSERT INTO events (id, user_id, title, description, location, category, start_at, end_at, all_day,
                       private, feed_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)",
                )
                .bind(new_id())
                .bind(&user_id)
                .bind(e.title.chars().take(200).collect::<String>())
                .bind(e.description.as_ref().map(|d| d.chars().take(2000).collect::<String>()))
                .bind(&e.location)
                .bind(&category)
                .bind(e.start)
                .bind(e.end)
                .bind(e.all_day)
                .bind(id)
                .bind(now())
                .bind(now())
                .execute(&mut *tx)
                .await?;
            }
            sqlx::query("UPDATE calendar_feeds SET last_error = NULL, last_sync_at = ? WHERE id = ?")
                .bind(now())
                .bind(id)
                .execute(&mut *tx)
                .await?;
            tx.commit().await?;
            Ok(events.len())
        }
    }
}

/// Resynchronise tous les flux (tâche de fond).
pub async fn sync_all_feeds(s: &AppState) {
    let ids: Vec<(String,)> = match sqlx::query_as("SELECT id FROM calendar_feeds").fetch_all(&s.db).await {
        Ok(ids) => ids,
        Err(e) => return tracing::warn!("liste des flux: {e}"),
    };
    for (id,) in ids {
        if let Err(e) = sync_feed(s, &id).await {
            tracing::warn!(feed = %id, "synchro ICS: {e}");
        }
    }
}

// --- Export ICS -----------------------------------------------------------------------------

#[derive(Deserialize)]
struct ExportQuery {
    /// `mine` : seulement mes événements ; par défaut tout le monde + réservations de voitures.
    scope: Option<String>,
}

#[derive(FromRow)]
struct ExportTrip {
    id: String,
    car: String,
    who: String,
    start: DateTime<Utc>,
    end: Option<DateTime<Utc>>,
    destination: Option<String>,
    reason: Option<String>,
    priority: String,
    public_transport_impossible: bool,
    note: Option<String>,
}

impl ExportTrip {
    fn description(&self) -> String {
        let priority = match self.priority.as_str() {
            "high" => "haute",
            "low" => "basse",
            _ => "normale",
        };
        let mut lines = Vec::new();
        if let Some(reason) = &self.reason {
            lines.push(format!("Motif : {reason}"));
        }
        lines.push(format!("Priorité : {priority}"));
        if self.public_transport_impossible {
            lines.push("Transports en commun impossibles".into());
        }
        if let Some(destination) = &self.destination {
            lines.push(format!("Destination : {destination}"));
        }
        if let Some(note) = &self.note {
            lines.push(format!("Notes : {note}"));
        }
        lines.join("\n")
    }
}

async fn export_ics(State(s): State<AppState>, Path(token): Path<String>, Query(q): Query<ExportQuery>) -> AppResult<impl IntoResponse> {
    let token = token.trim_end_matches(".ics");
    let viewer: CurrentUser = sqlx::query_as("SELECT id, username, email, name, color, role, member_group FROM users WHERE calendar_token = ? AND disabled = 0")
        .bind(token)
        .fetch_optional(&s.db)
        .await?
        .ok_or_else(|| AppError::not_found("Calendrier introuvable"))?;
    let features = crate::perms::features_for(&s, &viewer.group).await?;
    let open = |feature: &str| features.iter().any(|f| f == feature);
    if !open("agenda") {
        return Err(AppError::not_found("Calendrier introuvable"));
    }
    let mine = q.scope.as_deref() == Some("mine");
    let from = now() - Duration::days(60);
    let to = now() + Duration::days(365);
    let occ = occurrences(&s, Some(&viewer), from, to, mine.then_some(viewer.id.as_str())).await?;

    let mut events: Vec<ics::ExportEvent> = occ
        .into_iter()
        // Les événements importés de son propre agenda sont déjà dans son téléphone : pas de doublon.
        .filter(|o| !(o.event.feed_id.is_some() && o.event.user_id == viewer.id))
        .map(|o| ics::ExportEvent {
            uid: format!("{}@home.linv.dev", o.key.replace(':', "-")),
            title: if o.event.user_id == viewer.id { o.event.title } else { format!("{} · {}", o.event.user_name, o.event.title) },
            description: o.event.description,
            location: o.event.location,
            start: o.occurrence_start,
            end: o.occurrence_end,
            all_day: o.event.all_day,
        })
        .collect();

    if !mine && open("cars") {
        let trips: Vec<ExportTrip> = sqlx::query_as(
            "SELECT t.id, c.name AS car, u.name AS who, t.start_at AS start, COALESCE(t.returned_at, t.end_at) AS end,
                    t.destination, t.reason, t.priority, t.public_transport_impossible, t.note
             FROM car_trips t JOIN cars c ON c.id = t.car_id JOIN users u ON u.id = t.user_id
             WHERE t.status IN ('planned', 'ongoing', 'done') AND t.start_at BETWEEN ? AND ?",
        )
        .bind(from)
        .bind(to)
        .fetch_all(&s.db)
        .await?;
        for trip in trips {
            let description = trip.description();
            events.push(ics::ExportEvent {
                uid: format!("trip-{}@home.linv.dev", trip.id),
                title: format!("🚗 {} · {}", trip.car, trip.who),
                description: Some(description),
                location: trip.destination,
                start: trip.start,
                end: trip.end.filter(|end| *end > trip.start).unwrap_or(trip.start + Duration::hours(1)),
                all_day: false,
            });
        }
    }

    let body = ics::render_ics(&s.config.app_name, s.config.timezone, &events);
    Ok(([(header::CONTENT_TYPE, "text/calendar; charset=utf-8"), (header::CACHE_CONTROL, "private, max-age=300")], body))
}

/// Rappel 30 min avant les événements (horaires, pas « toute la journée ») de chacun.
pub async fn notify_reminders(s: &AppState) {
    let from = now() + Duration::minutes(25);
    let to = now() + Duration::minutes(31);
    let occ = match occurrences(s, None, from, to, None).await {
        Ok(o) => o,
        Err(e) => return tracing::warn!("rappels agenda: {}", e.message),
    };
    let tz = s.config.timezone;
    for o in occ.into_iter().filter(|o| !o.event.all_day && o.occurrence_start >= from && o.occurrence_start <= to) {
        if !push::once(s, &format!("rem:{}", o.key)).await {
            continue;
        }
        // Événement privé : titre masqué (la notification peut s'afficher sur l'écran verrouillé).
        let title = if o.event.private { "Événement privé".to_string() } else { o.event.title.clone() };
        let place = o.event.location.as_ref().filter(|_| !o.event.private).map(|l| format!(" · {l}")).unwrap_or_default();
        push::notify(
            s,
            vec![o.event.user_id.clone()],
            "event_reminder",
            Payload {
                title: format!("📅 Dans 30 min : {title}"),
                body: format!("À {}{place}", o.occurrence_start.with_timezone(&tz).format("%Hh%M")),
                url: "/agenda".into(),
                tag: format!("rem-{}", o.key),
            },
        );
    }
}
