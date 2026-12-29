//! Tâches récurrentes partagées : une échéance, une validation, puis la prochaine date.

use axum::{Json, Router, extract::{Path, State}, http::StatusCode, routing::{get, post}};
use chrono::{DateTime, Datelike, Duration, Months, NaiveDate, NaiveTime, Utc};
use serde::{Deserialize, Deserializer, Serialize};
use sqlx::{FromRow, SqliteConnection};

use crate::{
    auth::CurrentUser,
    error::{AppError, AppResult},
    state::{AppState, Db},
    util::{log_activity, new_id, now, required},
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/chores", get(list_chores).post(create_chore))
        .route("/chores/journal", get(journal::list).post(journal::create))
        .route("/chores/journal/{id}", axum::routing::delete(journal::cancel))
        .route("/chores/{id}", get(get_chore).patch(update_chore).delete(delete_chore))
        .route("/chores/{id}/complete", post(complete_chore))
        .route("/chores/{id}/undo", post(undo_chore))
        .route("/chores/{id}/history", get(history))
}

#[derive(Serialize, FromRow, Clone)]
struct ChoreRow {
    id: String,
    title: String,
    description: Option<String>,
    frequency: String,
    interval: i64,
    start_date: NaiveDate,
    next_due: NaiveDate,
    due_time: Option<String>,
    assigned_to: Option<String>,
    assigned_to_name: Option<String>,
    assigned_to_color: Option<String>,
    paused: bool,
    #[serde(skip)]
    schedule_version: i64,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

macro_rules! chore_select {
    () => {
        "SELECT c.id, c.title, c.description, c.frequency, c.interval, c.start_date, c.next_due,
         c.due_time, c.assigned_to, u.name AS assigned_to_name, u.color AS assigned_to_color,
         c.paused, c.schedule_version, c.created_at, c.updated_at
         FROM chores c LEFT JOIN users u ON u.id = c.assigned_to"
    };
}

#[derive(Serialize, FromRow, Clone)]
pub struct Completion {
    pub id: String,
    pub due_date: NaiveDate,
    pub completed_at: DateTime<Utc>,
    pub user_id: Option<String>,
    pub user_name: Option<String>,
    #[serde(skip)]
    next_due_after: NaiveDate,
    #[serde(skip)]
    schedule_version: i64,
}

macro_rules! completion_select {
    () => {
        "SELECT h.id, h.due_date, h.completed_at, h.user_id, u.name AS user_name, h.next_due_after, h.schedule_version
         FROM chore_completions h LEFT JOIN users u ON u.id = h.user_id"
    };
}

#[path = "chore_journal.rs"]
mod journal;

#[derive(Serialize)]
pub struct Chore {
    #[serde(flatten)]
    task: ChoreRow,
    last_completion: Option<Completion>,
    completed_today: bool,
    undo_available: bool,
}

#[derive(Serialize)]
struct ChoreList {
    today: NaiveDate,
    chores: Vec<Chore>,
}

fn local_today(at: DateTime<Utc>, tz: chrono_tz::Tz) -> NaiveDate {
    at.with_timezone(&tz).date_naive()
}

async fn row(conn: &mut SqliteConnection, id: &str) -> AppResult<ChoreRow> {
    sqlx::query_as(concat!(chore_select!(), " WHERE c.id = ?"))
        .bind(id).fetch_optional(conn).await?.ok_or_else(|| AppError::not_found("Tâche introuvable"))
}

async fn enrich(db: &Db, task: ChoreRow, today: NaiveDate, tz: chrono_tz::Tz) -> AppResult<Chore> {
    let last_completion: Option<Completion> = sqlx::query_as(concat!(completion_select!(),
        " WHERE h.chore_id = ? ORDER BY h.completed_at DESC, h.id DESC LIMIT 1"))
        .bind(&task.id).fetch_optional(db).await?;
    let completed_today = last_completion.as_ref().is_some_and(|completion| local_today(completion.completed_at, tz) == today);
    let undo_available = completed_today && last_completion.as_ref().is_some_and(|completion|
        completion.schedule_version == task.schedule_version && completion.next_due_after == task.next_due);
    Ok(Chore { task, last_completion, completed_today, undo_available })
}

async fn fetch_chore(s: &AppState, id: &str) -> AppResult<Chore> {
    let task = {
        let mut connection = s.db.acquire().await?;
        row(&mut connection, id).await?
    };
    enrich(&s.db, task, local_today(now(), s.config.timezone), s.config.timezone).await
}

async fn list_chores(State(s): State<AppState>, _u: CurrentUser) -> AppResult<Json<ChoreList>> {
    let today = local_today(now(), s.config.timezone);
    let rows: Vec<ChoreRow> = sqlx::query_as(concat!(chore_select!(), " ORDER BY c.paused, c.next_due, c.due_time, c.title"))
        .fetch_all(&s.db).await?;
    let mut chores = Vec::with_capacity(rows.len());
    for task in rows {
        chores.push(enrich(&s.db, task, today, s.config.timezone).await?);
    }
    Ok(Json(ChoreList { today, chores }))
}

async fn get_chore(State(s): State<AppState>, _u: CurrentUser, Path(id): Path<String>) -> AppResult<Json<Chore>> {
    Ok(Json(fetch_chore(&s, &id).await?))
}

/// Distinction entre un champ absent (préserver) et null (vider) en PATCH.
#[derive(Default)]
enum Change<T> {
    #[default]
    Missing,
    Present(Option<T>),
}

impl<'de, T: Deserialize<'de>> Deserialize<'de> for Change<T> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        Ok(Self::Present(Option::<T>::deserialize(deserializer)?))
    }
}

impl Change<String> {
    fn apply(self, previous: Option<String>) -> Option<String> {
        match self {
            Self::Missing => previous,
            Self::Present(value) => value.map(|s| s.trim().to_owned()).filter(|s| !s.is_empty()),
        }
    }
}

#[derive(Deserialize, Default)]
struct ChoreInput {
    title: Option<String>,
    #[serde(default)]
    description: Change<String>,
    frequency: Option<String>,
    interval: Option<i64>,
    start_date: Option<String>,
    #[serde(default)]
    due_time: Change<String>,
    #[serde(default)]
    assigned_to: Change<String>,
    paused: Option<bool>,
}

fn date_input(value: &str) -> AppResult<NaiveDate> {
    let date = NaiveDate::parse_from_str(value, "%Y-%m-%d").map_err(|_| AppError::bad_request("Date invalide (AAAA-MM-JJ)"))?;
    crate::ensure!(value.len() == 10 && date.format("%Y-%m-%d").to_string() == value, "Date invalide (AAAA-MM-JJ)");
    crate::util::check_dates([&date])?;
    Ok(date)
}

fn validate_schedule(frequency: &str, interval: i64) -> AppResult<()> {
    crate::ensure!(["daily", "weekly", "monthly"].contains(&frequency), "Fréquence invalide");
    crate::ensure!((1..=365).contains(&interval), "La fréquence doit être comprise entre 1 et 365");
    Ok(())
}

fn validate_time(time: &Option<String>) -> AppResult<()> {
    if let Some(time) = time {
        let valid = NaiveTime::parse_from_str(time, "%H:%M").ok()
            .is_some_and(|parsed| time.len() == 5 && parsed.format("%H:%M").to_string() == *time);
        crate::ensure!(valid, "Heure invalide (HH:MM)");
    }
    Ok(())
}

/// Première date de la série strictement après la borne, toujours calculée depuis l'ancre.
fn next_after(anchor: NaiveDate, frequency: &str, interval: i64, after: NaiveDate) -> AppResult<NaiveDate> {
    validate_schedule(frequency, interval)?;
    if anchor > after { return Ok(anchor); }
    let invalid = || AppError::bad_request("La prochaine échéance dépasse les dates prises en charge");
    match frequency {
        "daily" | "weekly" => {
            let step = interval * if frequency == "weekly" { 7 } else { 1 };
            let periods = (after - anchor).num_days() / step + 1;
            anchor.checked_add_signed(Duration::days(periods * step)).ok_or_else(invalid)
        }
        "monthly" => {
            let elapsed = i64::from(after.year() - anchor.year()) * 12 + i64::from(after.month()) - i64::from(anchor.month());
            let mut periods = elapsed / interval;
            loop {
                let months = u32::try_from(periods * interval).map_err(|_| invalid())?;
                let candidate = anchor.checked_add_months(Months::new(months)).ok_or_else(invalid)?;
                if candidate > after { return Ok(candidate); }
                periods += 1;
            }
        }
        _ => unreachable!(),
    }
}

async fn save(db: &Db, id: Option<&str>, b: ChoreInput, today: NaiveDate, at: DateTime<Utc>, tz: chrono_tz::Tz) -> AppResult<String> {
    let mut tx = db.begin_with("BEGIN IMMEDIATE").await?;
    let old = if let Some(id) = id { Some(row(&mut tx, id).await?) } else { None };
    let title = required(b.title.as_deref().or_else(|| old.as_ref().map(|task| task.title.as_str())).unwrap_or(""), "tâche", 160)?;
    let description = b.description.apply(old.as_ref().and_then(|task| task.description.clone()));
    crate::ensure!(description.as_ref().is_none_or(|value| value.chars().count() <= 4000), "Description trop longue (4000 caractères max)");
    let frequency = b.frequency.or_else(|| old.as_ref().map(|task| task.frequency.clone())).unwrap_or_else(|| "daily".into());
    let interval = b.interval.or_else(|| old.as_ref().map(|task| task.interval)).unwrap_or(1);
    validate_schedule(&frequency, interval)?;
    let start_date = match b.start_date {
        Some(value) => date_input(&value)?,
        None => old.as_ref().map(|task| task.start_date).ok_or_else(|| AppError::bad_request("Choisis une date de départ"))?,
    };
    let due_time = b.due_time.apply(old.as_ref().and_then(|task| task.due_time.clone()));
    validate_time(&due_time)?;
    let assigned_to = b.assigned_to.apply(old.as_ref().and_then(|task| task.assigned_to.clone()));
    let previous_assignee = old.as_ref().and_then(|task| task.assigned_to.clone());
    if let Some(user_id) = assigned_to.as_ref().filter(|_| assigned_to != previous_assignee) {
        let (valid,): (bool,) = sqlx::query_as("SELECT EXISTS(SELECT 1 FROM users WHERE id = ? AND disabled = 0)")
            .bind(user_id).fetch_one(&mut *tx).await?;
        crate::ensure!(valid, "Le membre choisi est introuvable ou désactivé");
    }
    let paused = b.paused.or_else(|| old.as_ref().map(|task| task.paused)).unwrap_or(false);
    let changed_schedule = old.as_ref().is_some_and(|task| task.frequency != frequency || task.interval != interval || task.start_date != start_date);
    let next_due = if let Some(task) = &old {
        if changed_schedule {
            let latest: Option<(DateTime<Utc>,)> = sqlx::query_as("SELECT completed_at FROM chore_completions WHERE chore_id = ? ORDER BY completed_at DESC, id DESC LIMIT 1")
                .bind(&task.id).fetch_optional(&mut *tx).await?;
            let already_done = latest.is_some_and(|(completed_at,)| local_today(completed_at, tz) == today);
            let after = if already_done { today } else { today.pred_opt().ok_or_else(|| AppError::bad_request("Date invalide"))? };
            next_after(start_date, &frequency, interval, after)?
        } else { task.next_due }
    } else { start_date };
    let id = id.map(str::to_owned).unwrap_or_else(new_id);
    if old.is_some() {
        sqlx::query("UPDATE chores SET title = ?, description = ?, frequency = ?, interval = ?, start_date = ?, next_due = ?, due_time = ?, assigned_to = ?, paused = ?, schedule_version = schedule_version + ?, updated_at = ? WHERE id = ?")
            .bind(title).bind(description).bind(frequency).bind(interval).bind(start_date).bind(next_due).bind(due_time).bind(assigned_to).bind(paused)
            .bind(i64::from(changed_schedule)).bind(at).bind(&id).execute(&mut *tx).await?;
    } else {
        sqlx::query("INSERT INTO chores (id, title, description, frequency, interval, start_date, next_due, due_time, assigned_to, paused, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
            .bind(&id).bind(title).bind(description).bind(frequency).bind(interval).bind(start_date).bind(next_due).bind(due_time).bind(assigned_to).bind(paused)
            .bind(at).bind(at).execute(&mut *tx).await?;
    }
    tx.commit().await?;
    Ok(id)
}

async fn create_chore(State(s): State<AppState>, u: CurrentUser, Json(b): Json<ChoreInput>) -> AppResult<Json<Chore>> {
    let at = now();
    let id = save(&s.db, None, b, local_today(at, s.config.timezone), at, s.config.timezone).await?;
    let chore = fetch_chore(&s, &id).await?;
    log_activity(&s.db, Some(&u.id), "chore", &format!("a ajouté la tâche {}", chore.task.title), Some(&id)).await;
    Ok(Json(chore))
}

async fn update_chore(State(s): State<AppState>, u: CurrentUser, Path(id): Path<String>, Json(b): Json<ChoreInput>) -> AppResult<Json<Chore>> {
    let at = now();
    save(&s.db, Some(&id), b, local_today(at, s.config.timezone), at, s.config.timezone).await?;
    let chore = fetch_chore(&s, &id).await?;
    log_activity(&s.db, Some(&u.id), "chore", &format!("a modifié la tâche {}", chore.task.title), Some(&id)).await;
    Ok(Json(chore))
}

async fn delete_chore(State(s): State<AppState>, u: CurrentUser, Path(id): Path<String>) -> AppResult<StatusCode> {
    let chore = fetch_chore(&s, &id).await?;
    sqlx::query("DELETE FROM chores WHERE id = ?").bind(&id).execute(&s.db).await?;
    log_activity(&s.db, Some(&u.id), "chore", &format!("a supprimé la tâche {}", chore.task.title), None).await;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
struct CompleteInput { due_date: String }

async fn complete(db: &Db, id: &str, u: &CurrentUser, due_date: NaiveDate, today: NaiveDate, at: DateTime<Utc>) -> AppResult<bool> {
    let mut tx = db.begin_with("BEGIN IMMEDIATE").await?;
    let task = row(&mut tx, id).await?;
    let (exists,): (bool,) = sqlx::query_as("SELECT EXISTS(SELECT 1 FROM chore_completions WHERE chore_id = ? AND due_date = ?)")
        .bind(id).bind(due_date).fetch_one(&mut *tx).await?;
    if exists { tx.commit().await?; return Ok(false); }
    crate::ensure!(!task.paused, "Cette tâche est en pause");
    if task.next_due != due_date { return Err(AppError::conflict("Cette échéance a changé. La liste va être actualisée.")); }
    crate::ensure!(due_date <= today, "Cette tâche n'est pas encore à faire");
    let next_due = next_after(task.start_date, &task.frequency, task.interval, today)?;
    let completion_id = new_id();
    sqlx::query("INSERT INTO chore_completions (id, chore_id, due_date, next_due_after, schedule_version, user_id, completed_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .bind(&completion_id).bind(id).bind(due_date).bind(next_due).bind(task.schedule_version).bind(&u.id).bind(at).execute(&mut *tx).await?;
    journal::record_completion(&mut tx, &task.id, &completion_id, &task.title, &u.id, at).await?;
    sqlx::query("UPDATE chores SET next_due = ?, updated_at = ? WHERE id = ?")
        .bind(next_due).bind(at).bind(id).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(true)
}

async fn complete_chore(State(s): State<AppState>, u: CurrentUser, Path(id): Path<String>, Json(b): Json<CompleteInput>) -> AppResult<Json<Chore>> {
    let at = now();
    let changed = complete(&s.db, &id, &u, date_input(&b.due_date)?, local_today(at, s.config.timezone), at).await?;
    let chore = fetch_chore(&s, &id).await?;
    if changed { log_activity(&s.db, Some(&u.id), "chore", &format!("a fait la tâche {}", chore.task.title), Some(&id)).await; }
    Ok(Json(chore))
}

#[derive(Deserialize)]
struct UndoInput { completion_id: String }

#[derive(FromRow)]
struct UndoRecord {
    id: String,
    due_date: NaiveDate,
    next_due_after: NaiveDate,
    schedule_version: i64,
    user_id: Option<String>,
    completed_at: DateTime<Utc>,
}

async fn undo(db: &Db, id: &str, u: &CurrentUser, completion_id: &str, today: NaiveDate, at: DateTime<Utc>, tz: chrono_tz::Tz) -> AppResult<()> {
    let mut tx = db.begin_with("BEGIN IMMEDIATE").await?;
    let task = row(&mut tx, id).await?;
    let last: UndoRecord = sqlx::query_as("SELECT id, due_date, next_due_after, schedule_version, user_id, completed_at FROM chore_completions WHERE chore_id = ? ORDER BY completed_at DESC, id DESC LIMIT 1")
        .bind(id).fetch_optional(&mut *tx).await?.ok_or_else(|| AppError::conflict("Cette validation a déjà été annulée"))?;
    if last.id != completion_id { return Err(AppError::conflict("Seule la dernière validation peut être annulée")); }
    if last.user_id.as_deref() != Some(u.id.as_str()) && !u.is_admin() { return Err(AppError::forbidden("Seul l'auteur ou un administrateur peut annuler cette validation")); }
    crate::ensure!(local_today(last.completed_at, tz) == today, "Seule une validation d'aujourd'hui peut être annulée");
    if task.schedule_version != last.schedule_version || task.next_due != last.next_due_after {
        return Err(AppError::conflict("Le calendrier de cette tâche a changé depuis la validation"));
    }
    sqlx::query("UPDATE chore_log_entries SET undone_at = ? WHERE completion_id = ? AND undone_at IS NULL")
        .bind(at).bind(completion_id).execute(&mut *tx).await?;
    sqlx::query("DELETE FROM chore_completions WHERE id = ?").bind(completion_id).execute(&mut *tx).await?;
    sqlx::query("UPDATE chores SET next_due = ?, updated_at = ? WHERE id = ?")
        .bind(last.due_date).bind(at).bind(id).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok(())
}

async fn undo_chore(State(s): State<AppState>, u: CurrentUser, Path(id): Path<String>, Json(b): Json<UndoInput>) -> AppResult<Json<Chore>> {
    let at = now();
    undo(&s.db, &id, &u, &b.completion_id, local_today(at, s.config.timezone), at, s.config.timezone).await?;
    let chore = fetch_chore(&s, &id).await?;
    log_activity(&s.db, Some(&u.id), "chore", &format!("a annulé sa validation de la tâche {}", chore.task.title), Some(&id)).await;
    Ok(Json(chore))
}

async fn history(State(s): State<AppState>, _u: CurrentUser, Path(id): Path<String>) -> AppResult<Json<Vec<Completion>>> {
    {
        let mut connection = s.db.acquire().await?;
        row(&mut connection, &id).await?;
    }
    Ok(Json(sqlx::query_as(concat!(completion_select!(), " WHERE h.chore_id = ? ORDER BY h.completed_at DESC, h.id DESC LIMIT 50"))
        .bind(id).fetch_all(&s.db).await?))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};

    fn date(value: &str) -> NaiveDate { date_input(value).unwrap() }
    fn at(value: &str) -> DateTime<Utc> { value.parse().unwrap() }
    fn today() -> NaiveDate { date("2026-12-04") }
    fn time() -> DateTime<Utc> { at("2026-12-04T10:00:00Z") }
    fn tz() -> chrono_tz::Tz { chrono_tz::Europe::Paris }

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
        for id in ["alice", "bob", "disabled"] {
            sqlx::query("INSERT INTO users (id, username, name, calendar_token, disabled, created_at) VALUES (?1, ?1, ?1, ?1, ?2, ?3)")
                .bind(id).bind(id == "disabled").bind(time()).execute(db).await.unwrap();
        }
    }

    fn input(value: Value) -> ChoreInput { serde_json::from_value(value).unwrap() }

    async fn create(db: &Db, start: &str) -> String {
        save(db, None, input(json!({ "title": "Promener le chien", "start_date": start })), today(), time(), tz()).await.unwrap()
    }

    async fn task(db: &Db, id: &str) -> ChoreRow {
        let mut connection = db.acquire().await.unwrap();
        row(&mut connection, id).await.unwrap()
    }

    async fn completions(db: &Db, id: &str) -> Vec<Completion> {
        sqlx::query_as(concat!(completion_select!(), " WHERE h.chore_id = ? ORDER BY h.completed_at DESC, h.id DESC"))
            .bind(id).fetch_all(db).await.unwrap()
    }

    #[test]
    fn recurrence_stays_on_its_anchor_and_handles_month_ends_and_leap_years() {
        for (start, frequency, interval, after, expected) in [
            ("2026-12-01", "daily", 2, "2026-12-04", "2026-12-05"),
            ("2026-12-01", "daily", 1, "2027-01-01", "2027-01-02"),
            ("2026-01-01", "weekly", 2, "2026-01-28", "2026-01-29"),
            ("2026-01-31", "monthly", 1, "2026-01-31", "2026-02-28"),
            ("2026-01-31", "monthly", 1, "2026-02-28", "2026-03-31"),
            ("2024-01-31", "monthly", 1, "2024-02-28", "2024-02-29"),
            ("2024-01-31", "monthly", 1, "2024-02-29", "2024-03-31"),
            ("2026-01-31", "monthly", 2, "2026-03-31", "2026-05-31"),
            ("2027-01-01", "weekly", 1, "2026-12-04", "2027-01-01"),
        ] {
            assert_eq!(next_after(date(start), frequency, interval, date(after)).unwrap(), date(expected), "{start}/{frequency}/{interval}/{after}");
        }
    }

    #[test]
    fn household_day_is_local_even_at_midnight_and_daylight_saving_changes() {
        assert_eq!(local_today(at("2026-12-03T23:30:00Z"), tz()), today());
        assert_eq!(local_today(at("2026-03-28T23:30:00Z"), tz()), date("2026-03-29"));
        assert_eq!(local_today(at("2026-03-29T22:30:00Z"), tz()), date("2026-03-30"));
        assert_eq!(local_today(at("2026-10-25T00:30:00Z"), tz()), date("2026-10-25"));
        assert_eq!(local_today(at("2026-10-25T01:30:00Z"), tz()), date("2026-10-25"));
        assert_eq!(local_today(at("2026-10-25T23:30:00Z"), tz()), date("2026-10-26"));
    }

    #[tokio::test]
    async fn invalid_title_dates_frequency_time_or_assignee_never_create_a_task() {
        let db = database().await;
        for invalid in [
            json!({ "title": "  " }), json!({ "title": "x".repeat(161) }),
            json!({ "description": "x".repeat(4001) }), json!({ "start_date": "2026-02-31" }),
            json!({ "start_date": "2026-2-01" }), json!({ "frequency": "yearly" }),
            json!({ "interval": 0 }), json!({ "interval": 366 }), json!({ "due_time": "24:00" }),
            json!({ "due_time": "9:00" }), json!({ "due_time": "12:99" }),
            json!({ "assigned_to": "missing" }), json!({ "assigned_to": "disabled" }),
        ] {
            let mut value = json!({ "title": "Chien", "start_date": "2026-12-04" });
            for (key, field) in invalid.as_object().unwrap() { value[key] = field.clone(); }
            assert_eq!(save(&db, None, input(value.clone()), today(), time(), tz()).await.unwrap_err().status, StatusCode::BAD_REQUEST, "{value}");
        }
        assert!(save(&db, None, input(json!({ "title": "Chien" })), today(), time(), tz()).await.is_err());
        assert!(serde_json::from_value::<ChoreInput>(json!({ "interval": 1.5 })).is_err());
        let (count,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM chores").fetch_one(&db).await.unwrap();
        assert_eq!(count, 0);
    }

    #[tokio::test]
    async fn completion_preserves_who_did_it_and_advances_past_all_missed_occurrences() {
        let db = database().await;
        let id = create(&db, "2026-11-01").await;
        assert!(complete(&db, &id, &actor("alice"), date("2026-11-01"), today(), time()).await.unwrap());
        assert_eq!(task(&db, &id).await.next_due, date("2026-12-05"));
        let history = completions(&db, &id).await;
        assert_eq!(history.len(), 1);
        assert_eq!(history[0].due_date, date("2026-11-01"));
        assert_eq!(history[0].user_id.as_deref(), Some("alice"));
        assert!(!complete(&db, &id, &actor("bob"), date("2026-11-01"), today(), time()).await.unwrap());
        assert_eq!(task(&db, &id).await.next_due, date("2026-12-05"));
        assert_eq!(completions(&db, &id).await.len(), 1);
        let enriched = enrich(&db, task(&db, &id).await, today(), tz()).await.unwrap();
        assert!(enriched.completed_today);
        assert!(enriched.undo_available);
    }

    #[tokio::test]
    async fn stale_future_and_paused_completions_leave_state_unchanged() {
        let db = database().await;
        let id = create(&db, "2026-12-05").await;
        assert!(complete(&db, &id, &actor("alice"), date("2026-12-05"), today(), time()).await.is_err());
        assert_eq!(complete(&db, &id, &actor("alice"), today(), today(), time()).await.unwrap_err().status, StatusCode::CONFLICT);
        save(&db, Some(&id), input(json!({ "paused": true, "start_date": "2026-12-04" })), today(), time(), tz()).await.unwrap();
        assert!(complete(&db, &id, &actor("alice"), today(), today(), time()).await.is_err());
        assert_eq!(task(&db, &id).await.next_due, today());
        assert!(completions(&db, &id).await.is_empty());
    }

    #[tokio::test]
    async fn completion_and_next_due_roll_back_together_on_database_failure() {
        let db = database().await;
        let id = create(&db, "2026-12-04").await;
        sqlx::raw_sql("CREATE TRIGGER refuse_chore_update BEFORE UPDATE OF next_due ON chores BEGIN SELECT RAISE(ABORT, 'test rollback'); END;")
            .execute(&db).await.unwrap();
        assert!(complete(&db, &id, &actor("alice"), today(), today(), time()).await.is_err());
        assert_eq!(task(&db, &id).await.next_due, today());
        assert!(completions(&db, &id).await.is_empty());
    }

    #[tokio::test]
    async fn undo_is_restricted_to_the_latest_completion_author_or_admin_today() {
        let db = database().await;
        let id = create(&db, "2026-12-03").await;
        complete(&db, &id, &actor("alice"), date("2026-12-03"), date("2026-12-03"), at("2026-12-03T10:00:00Z")).await.unwrap();
        let previous = completions(&db, &id).await[0].id.clone();
        assert!(undo(&db, &id, &actor("alice"), &previous, today(), time(), tz()).await.is_err());
        complete(&db, &id, &actor("alice"), today(), today(), time()).await.unwrap();
        let latest = completions(&db, &id).await[0].id.clone();
        assert!(undo(&db, &id, &actor("alice"), &previous, today(), time(), tz()).await.is_err());
        assert_eq!(undo(&db, &id, &actor("bob"), &latest, today(), time(), tz()).await.unwrap_err().status, StatusCode::FORBIDDEN);
        let mut admin = actor("bob"); admin.role = "admin".into();
        undo(&db, &id, &admin, &latest, today(), time(), tz()).await.unwrap();
        assert_eq!(task(&db, &id).await.next_due, today());
        assert_eq!(completions(&db, &id).await.len(), 1);
        assert_eq!(completions(&db, &id).await[0].id, previous);
        assert!(complete(&db, &id, &actor("bob"), today(), today(), time() + Duration::seconds(1)).await.unwrap());
    }

    #[tokio::test]
    async fn editing_metadata_or_resending_the_same_schedule_preserves_the_next_due_and_undo() {
        let db = database().await;
        let id = save(&db, None, input(json!({ "title": " Chien ", "description": " Sortie ", "start_date": "2026-12-04", "due_time": "08:30", "assigned_to": "alice" })), today(), time(), tz()).await.unwrap();
        complete(&db, &id, &actor("alice"), today(), today(), time()).await.unwrap();
        let completion = completions(&db, &id).await[0].id.clone();
        save(&db, Some(&id), input(json!({ "title": "Balade", "frequency": "daily", "interval": 1, "start_date": "2026-12-04", "description": null, "assigned_to": "", "due_time": null })), today(), time(), tz()).await.unwrap();
        let current = task(&db, &id).await;
        assert_eq!(current.title, "Balade");
        assert!(current.description.is_none());
        assert!(current.assigned_to.is_none());
        assert!(current.due_time.is_none());
        assert_eq!(current.next_due, date("2026-12-05"));
        undo(&db, &id, &actor("alice"), &completion, today(), time(), tz()).await.unwrap();
        assert_eq!(task(&db, &id).await.next_due, today());
    }

    #[tokio::test]
    async fn changing_the_calendar_preserves_history_and_invalidates_the_old_undo() {
        let db = database().await;
        let id = create(&db, "2026-12-04").await;
        complete(&db, &id, &actor("alice"), today(), today(), time()).await.unwrap();
        let completion = completions(&db, &id).await[0].id.clone();
        save(&db, Some(&id), input(json!({ "frequency": "weekly" })), today(), time(), tz()).await.unwrap();
        assert_eq!(task(&db, &id).await.next_due, date("2026-12-11"));
        assert!(!enrich(&db, task(&db, &id).await, today(), tz()).await.unwrap().undo_available);
        assert_eq!(undo(&db, &id, &actor("alice"), &completion, today(), time(), tz()).await.unwrap_err().status, StatusCode::CONFLICT);
        assert_eq!(completions(&db, &id).await[0].id, completion);
    }

    #[tokio::test]
    async fn disabling_an_assignee_does_not_prevent_editing_or_pausing_the_existing_task() {
        let db = database().await;
        let id = save(&db, None, input(json!({ "title": "Chien", "start_date": "2026-12-04", "assigned_to": "alice" })), today(), time(), tz()).await.unwrap();
        sqlx::query("UPDATE users SET disabled = 1 WHERE id = 'alice'").execute(&db).await.unwrap();
        save(&db, Some(&id), input(json!({ "paused": true, "assigned_to": "alice" })), today(), time(), tz()).await.unwrap();
        let current = task(&db, &id).await;
        assert!(current.paused);
        assert_eq!(current.assigned_to.as_deref(), Some("alice"));
        assert!(save(&db, None, input(json!({ "title": "Autre", "start_date": "2026-12-04", "assigned_to": "alice" })), today(), time(), tz()).await.is_err());
    }

    #[tokio::test]
    async fn simultaneous_checks_record_only_one_completion_and_never_advance_twice() {
        let dir = std::env::temp_dir().join(format!("home-chores-{}", new_id()));
        std::fs::create_dir_all(&dir).unwrap();
        let options = sqlx::sqlite::SqliteConnectOptions::new().filename(dir.join("test.db")).create_if_missing(true)
            .foreign_keys(true).journal_mode(sqlx::sqlite::SqliteJournalMode::Wal).busy_timeout(std::time::Duration::from_secs(5));
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(4).connect_with(options).await.unwrap();
        sqlx::migrate!("./migrations").run(&db).await.unwrap(); seed(&db).await;
        let id = create(&db, "2026-12-04").await;
        let alice = actor("alice"); let bob = actor("bob");
        let (a, b) = tokio::join!(
            complete(&db, &id, &alice, today(), today(), time()),
            complete(&db, &id, &bob, today(), today(), time()),
        );
        assert_eq!(usize::from(a.unwrap()) + usize::from(b.unwrap()), 1);
        assert_eq!(task(&db, &id).await.next_due, date("2026-12-05"));
        assert_eq!(completions(&db, &id).await.len(), 1);
        db.close().await; std::fs::remove_dir_all(dir).unwrap();
    }
}
