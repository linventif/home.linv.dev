//! Journal du quotidien : titres conservés, auteur authentifié et heure du serveur.

use super::*;
use axum::extract::Query;

#[derive(Debug, Serialize, FromRow)]
struct EntryRow {
    id: String,
    title: String,
    source: String,
    chore_id: Option<String>,
    completion_id: Option<String>,
    user_id: Option<String>,
    user_name: Option<String>,
    user_color: Option<String>,
    completed_at: DateTime<Utc>,
    #[serde(skip)]
    undone_at: Option<DateTime<Utc>>,
    #[serde(skip)]
    chore_can_undo: bool,
}

macro_rules! entry_select {
    () => {
        "SELECT e.id, e.title, e.source, e.chore_id, e.completion_id, e.user_id,
         u.name AS user_name, u.color AS user_color, e.completed_at, e.undone_at,
         CASE WHEN c.id IS NOT NULL AND h.id IS NOT NULL
             AND c.schedule_version = h.schedule_version AND c.next_due = h.next_due_after
             AND h.id = (SELECT latest.id FROM chore_completions latest WHERE latest.chore_id = c.id ORDER BY latest.completed_at DESC, latest.id DESC LIMIT 1)
         THEN 1 ELSE 0 END AS chore_can_undo
         FROM chore_log_entries e
         LEFT JOIN users u ON u.id = e.user_id
         LEFT JOIN chores c ON c.id = e.chore_id
         LEFT JOIN chore_completions h ON h.id = e.completion_id"
    };
}

#[derive(Debug, Serialize)]
pub(super) struct LogEntry {
    #[serde(flatten)]
    entry: EntryRow,
    undo_available: bool,
}

impl EntryRow {
    fn for_viewer(self, viewer: &CurrentUser, today: NaiveDate, tz: chrono_tz::Tz) -> LogEntry {
        let owns = self.user_id.as_deref() == Some(viewer.id.as_str()) || viewer.is_admin();
        let undo_available = self.undone_at.is_none() && owns && local_today(self.completed_at, tz) == today
            && (self.source == "quick" || self.chore_can_undo);
        LogEntry { entry: self, undo_available }
    }
}

async fn fetch_entry(conn: &mut SqliteConnection, id: &str) -> AppResult<EntryRow> {
    sqlx::query_as(concat!(entry_select!(), " WHERE e.id = ?"))
        .bind(id).fetch_optional(conn).await?.ok_or_else(|| AppError::not_found("Action introuvable"))
}

fn day_bounds(day: NaiveDate, tz: chrono_tz::Tz) -> AppResult<(DateTime<Utc>, DateTime<Utc>)> {
    let next = day.succ_opt().ok_or_else(|| AppError::bad_request("Date invalide"))?;
    let midnight = |date: NaiveDate| date.and_hms_opt(0, 0, 0).unwrap().and_local_timezone(tz)
        .earliest().map(|value| value.with_timezone(&Utc)).ok_or_else(|| AppError::bad_request("Cette journée n'est pas disponible dans le fuseau de la maison"));
    Ok((midnight(day)?, midnight(next)?))
}

#[derive(Deserialize)]
pub(super) struct JournalQuery {
    day: Option<String>,
}

#[derive(Serialize)]
pub(super) struct Journal {
    today: NaiveDate,
    day: NaiveDate,
    timezone: String,
    entries: Vec<LogEntry>,
}

async fn day_entries(db: &Db, viewer: &CurrentUser, day: NaiveDate, today: NaiveDate, tz: chrono_tz::Tz) -> AppResult<Vec<LogEntry>> {
    let (from, to) = day_bounds(day, tz)?;
    let entries: Vec<EntryRow> = sqlx::query_as(concat!(entry_select!(),
        " WHERE e.undone_at IS NULL AND julianday(e.completed_at) >= julianday(?) AND julianday(e.completed_at) < julianday(?)
          ORDER BY julianday(e.completed_at) DESC, e.id DESC"))
        .bind(from).bind(to).fetch_all(db).await?;
    Ok(entries.into_iter().map(|entry| entry.for_viewer(viewer, today, tz)).collect())
}

pub(super) async fn list(State(s): State<AppState>, u: CurrentUser, Query(q): Query<JournalQuery>) -> AppResult<Json<Journal>> {
    let today = local_today(now(), s.config.timezone);
    let day = q.day.as_deref().map(date_input).transpose()?.unwrap_or(today);
    let entries = day_entries(&s.db, &u, day, today, s.config.timezone).await?;
    Ok(Json(Journal { today, day, timezone: s.config.timezone.to_string(), entries }))
}

pub(super) async fn record_completion(conn: &mut SqliteConnection, chore_id: &str, completion_id: &str, title: &str, user_id: &str, at: DateTime<Utc>) -> AppResult<()> {
    sqlx::query("INSERT INTO chore_log_entries (id, title, user_id, source, chore_id, completion_id, completed_at) VALUES (?, ?, ?, 'chore', ?, ?, ?)")
        .bind(format!("chore-{completion_id}")).bind(title).bind(user_id).bind(chore_id).bind(completion_id).bind(at).execute(conn).await?;
    Ok(())
}

#[derive(Deserialize)]
pub(super) struct QuickInput {
    title: String,
    request_id: String,
}

async fn record_quick(db: &Db, u: &CurrentUser, b: QuickInput, at: DateTime<Utc>) -> AppResult<(String, bool)> {
    let title = required(&b.title, "action", 160)?;
    let request_id = required(&b.request_id, "identifiant de l'envoi", 80)?;
    let mut tx = db.begin_with("BEGIN IMMEDIATE").await?;
    let existing: Option<EntryRow> = sqlx::query_as(concat!(entry_select!(), " WHERE e.user_id = ? AND e.request_id = ?"))
        .bind(&u.id).bind(&request_id).fetch_optional(&mut *tx).await?;
    if let Some(entry) = existing {
        if entry.title != title { return Err(AppError::conflict("Cet envoi correspond déjà à une autre action. Réessaie avec un nouvel envoi.")); }
        if entry.undone_at.is_some() { return Err(AppError::conflict("Cette action a déjà été annulée. Fais un nouvel envoi pour l'enregistrer à nouveau.")); }
        tx.commit().await?;
        return Ok((entry.id, false));
    }
    let id = new_id();
    sqlx::query("INSERT INTO chore_log_entries (id, title, user_id, source, completed_at, request_id) VALUES (?, ?, ?, 'quick', ?, ?)")
        .bind(&id).bind(&title).bind(&u.id).bind(at).bind(request_id).execute(&mut *tx).await?;
    tx.commit().await?;
    Ok((id, true))
}

pub(super) async fn create(State(s): State<AppState>, u: CurrentUser, Json(b): Json<QuickInput>) -> AppResult<Json<LogEntry>> {
    let at = now();
    let (id, changed) = record_quick(&s.db, &u, b, at).await?;
    let entry = {
        let mut connection = s.db.acquire().await?;
        fetch_entry(&mut connection, &id).await?
    };
    if entry.undone_at.is_some() { return Err(AppError::conflict("Cette action a déjà été annulée.")); }
    if changed { log_activity(&s.db, Some(&u.id), "chore", &format!("a fait : {}", entry.title), Some(&id)).await; }
    Ok(Json(entry.for_viewer(&u, local_today(at, s.config.timezone), s.config.timezone)))
}

async fn cancel_quick(db: &Db, viewer: &CurrentUser, id: &str, today: NaiveDate, at: DateTime<Utc>, tz: chrono_tz::Tz) -> AppResult<(String, bool)> {
    let mut tx = db.begin_with("BEGIN IMMEDIATE").await?;
    let entry = fetch_entry(&mut tx, id).await?;
    if entry.user_id.as_deref() != Some(viewer.id.as_str()) && !viewer.is_admin() {
        return Err(AppError::forbidden("Seul l'auteur ou un administrateur peut annuler cette action"));
    }
    crate::ensure!(entry.source == "quick", "Annule cette validation depuis sa tâche prévue");
    crate::ensure!(local_today(entry.completed_at, tz) == today, "Seule une action d'aujourd'hui peut être annulée");
    let changed = entry.undone_at.is_none();
    if changed {
        sqlx::query("UPDATE chore_log_entries SET undone_at = ? WHERE id = ?")
            .bind(at).bind(id).execute(&mut *tx).await?;
    }
    tx.commit().await?;
    Ok((entry.title, changed))
}

pub(super) async fn cancel(State(s): State<AppState>, u: CurrentUser, Path(id): Path<String>) -> AppResult<StatusCode> {
    let at = now();
    let (title, changed) = cancel_quick(&s.db, &u, &id, local_today(at, s.config.timezone), at, s.config.timezone).await?;
    if changed { log_activity(&s.db, Some(&u.id), "chore", &format!("a annulé une action : {title}"), Some(&id)).await; }
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn date(value: &str) -> NaiveDate { date_input(value).unwrap() }
    fn at(value: &str) -> DateTime<Utc> { value.parse().unwrap() }
    fn today() -> NaiveDate { date("2026-12-04") }
    fn time() -> DateTime<Utc> { at("2026-12-04T10:00:00Z") }
    fn tz() -> chrono_tz::Tz { chrono_tz::Europe::Paris }

    fn actor(id: &str) -> CurrentUser {
        CurrentUser { id: id.into(), username: id.into(), email: None, name: id.into(), color: "#64748b".into(),
            role: "member".into(), group: "family".into(), session: None, active_at: None }
    }

    fn admin() -> CurrentUser {
        let mut user = actor("bob");
        user.role = "admin".into();
        user
    }

    fn quick(title: &str, request_id: &str) -> QuickInput { QuickInput { title: title.into(), request_id: request_id.into() } }

    async fn seed(db: &Db) {
        for id in ["alice", "bob"] {
            sqlx::query("INSERT INTO users (id, username, name, calendar_token, created_at) VALUES (?1, ?1, ?1, ?1, ?2)")
                .bind(id).bind(time()).execute(db).await.unwrap();
        }
    }

    async fn database() -> Db {
        let options = sqlx::sqlite::SqliteConnectOptions::new().filename(":memory:").foreign_keys(true);
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect_with(options).await.unwrap();
        sqlx::migrate!("./migrations").run(&db).await.unwrap();
        seed(&db).await;
        db
    }

    async fn chore(db: &Db, title: &str) -> String {
        let input: ChoreInput = serde_json::from_value(json!({ "title": title, "start_date": "2026-12-04" })).unwrap();
        save(db, None, input, today(), time(), tz()).await.unwrap()
    }

    async fn logged(db: &Db, viewer: &CurrentUser) -> Vec<LogEntry> {
        day_entries(db, viewer, today(), today(), tz()).await.unwrap()
    }

    #[tokio::test]
    async fn quick_actions_are_validated_attributed_by_the_server_and_idempotent_per_user() {
        let db = database().await;
        let alice = actor("alice");
        for (title, key) in [("", "key"), ("  ", "key"), (&"x".repeat(161), "key"), ("Poubelles", ""), ("Poubelles", &"x".repeat(81))] {
            assert_eq!(record_quick(&db, &alice, quick(title, key), time()).await.unwrap_err().status, StatusCode::BAD_REQUEST);
        }
        assert!(logged(&db, &alice).await.is_empty());
        // Ni un autre auteur ni un horaire client ne sont acceptés par le contrat.
        let input: QuickInput = serde_json::from_value(json!({ "title": "  Sorti les poubelles  ", "request_id": "same", "user_id": "bob", "completed_at": "2020-01-01T00:00:00Z" })).unwrap();
        let (first, changed) = record_quick(&db, &alice, input, time()).await.unwrap();
        assert!(changed);
        let entries = logged(&db, &alice).await;
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].entry.user_id.as_deref(), Some("alice"));
        assert_eq!(entries[0].entry.completed_at, time());
        assert_eq!(entries[0].entry.title, "Sorti les poubelles");
        assert!(entries[0].undo_available);
        assert_eq!(record_quick(&db, &alice, quick("Sorti les poubelles", "same"), time()).await.unwrap(), (first.clone(), false));
        assert_eq!(record_quick(&db, &alice, quick("Autre action", "same"), time()).await.unwrap_err().status, StatusCode::CONFLICT);
        let (second, changed) = record_quick(&db, &alice, quick("Sorti les poubelles", "second"), time()).await.unwrap();
        assert!(changed);
        assert_ne!(first, second);
        let (third, _) = record_quick(&db, &actor("bob"), quick("Sorti les poubelles", "same"), time()).await.unwrap();
        assert_ne!(first, third);
        assert_eq!(logged(&db, &alice).await.len(), 3);
    }

    #[tokio::test]
    async fn scheduled_completions_are_logged_once_with_a_snapshot_and_survive_task_deletion() {
        let db = database().await;
        let alice = actor("alice");
        let id = chore(&db, "Promener le chien").await;
        assert!(complete(&db, &id, &alice, today(), today(), time()).await.unwrap());
        assert!(!complete(&db, &id, &actor("bob"), today(), today(), time()).await.unwrap());
        let entries = logged(&db, &alice).await;
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].entry.source, "chore");
        let completion = entries[0].entry.completion_id.clone().unwrap();
        let log_id = entries[0].entry.id.clone();
        assert!(entries[0].undo_available);
        assert!(!logged(&db, &actor("bob")).await[0].undo_available);
        assert!(logged(&db, &admin()).await[0].undo_available);
        let input: ChoreInput = serde_json::from_value(json!({ "title": "Balade du chien" })).unwrap();
        save(&db, Some(&id), input, today(), time(), tz()).await.unwrap();
        assert_eq!(logged(&db, &alice).await[0].entry.title, "Promener le chien");
        undo(&db, &id, &alice, &completion, today(), time(), tz()).await.unwrap();
        assert!(logged(&db, &alice).await.is_empty());
        let old = { let mut conn = db.acquire().await.unwrap(); fetch_entry(&mut conn, &log_id).await.unwrap() };
        assert!(old.undone_at.is_some());
        assert!(old.completion_id.is_none());
        assert!(complete(&db, &id, &alice, today(), today(), time()).await.unwrap());
        sqlx::query("DELETE FROM chores WHERE id = ?").bind(&id).execute(&db).await.unwrap();
        let retained = logged(&db, &alice).await;
        assert_eq!(retained.len(), 1);
        assert_eq!(retained[0].entry.title, "Balade du chien");
        assert_eq!(retained[0].entry.user_id.as_deref(), Some("alice"));
        assert!(retained[0].entry.chore_id.is_none());
        assert!(retained[0].entry.completion_id.is_none());
        assert!(!retained[0].undo_available);
    }

    #[tokio::test]
    async fn cancellations_require_the_author_or_admin_today_and_never_resurrect_a_retried_action() {
        let db = database().await;
        let alice = actor("alice");
        let (id, _) = record_quick(&db, &alice, quick("Lave-vaisselle", "first"), time()).await.unwrap();
        assert_eq!(cancel_quick(&db, &actor("bob"), &id, today(), time(), tz()).await.unwrap_err().status, StatusCode::FORBIDDEN);
        assert!(!logged(&db, &actor("bob")).await[0].undo_available);
        assert!(cancel_quick(&db, &admin(), &id, today(), time(), tz()).await.unwrap().1);
        assert!(!cancel_quick(&db, &alice, &id, today(), time(), tz()).await.unwrap().1);
        assert!(logged(&db, &alice).await.is_empty());
        assert_eq!(record_quick(&db, &alice, quick("Lave-vaisselle", "first"), time()).await.unwrap_err().status, StatusCode::CONFLICT);
        assert!(record_quick(&db, &alice, quick("Lave-vaisselle", "second"), time()).await.unwrap().1);
        let (yesterday, _) = record_quick(&db, &alice, quick("Hier", "yesterday"), at("2026-12-03T10:00:00Z")).await.unwrap();
        assert_eq!(cancel_quick(&db, &alice, &yesterday, today(), time(), tz()).await.unwrap_err().status, StatusCode::BAD_REQUEST);
        let id = chore(&db, "Prévu").await;
        complete(&db, &id, &alice, today(), today(), time()).await.unwrap();
        let planned = logged(&db, &alice).await.into_iter().find(|entry| entry.entry.source == "chore").unwrap();
        assert_eq!(cancel_quick(&db, &alice, &planned.entry.id, today(), time(), tz()).await.unwrap_err().status, StatusCode::BAD_REQUEST);
        assert_eq!(logged(&db, &alice).await.len(), 2);
    }

    #[test]
    fn journal_day_uses_local_midnights_including_short_and_long_days() {
        let (from, to) = day_bounds(date("2026-03-29"), tz()).unwrap();
        assert_eq!(from, at("2026-03-28T23:00:00Z"));
        assert_eq!((to - from).num_hours(), 23);
        let (from, to) = day_bounds(date("2026-10-25"), tz()).unwrap();
        assert_eq!(from, at("2026-10-24T22:00:00Z"));
        assert_eq!((to - from).num_hours(), 25);
    }

    #[tokio::test]
    async fn a_day_contains_its_exact_local_boundaries_and_sort_order() {
        let db = database().await;
        let alice = actor("alice");
        for (key, timestamp) in [
            ("before", "2026-03-28T22:59:59Z"),
            ("first", "2026-03-28T23:00:00Z"),
            ("last", "2026-03-29T21:59:59Z"),
            ("next", "2026-03-29T22:00:00Z"),
        ] { record_quick(&db, &alice, quick(key, key), at(timestamp)).await.unwrap(); }
        let entries = day_entries(&db, &alice, date("2026-03-29"), date("2026-03-30"), tz()).await.unwrap();
        assert_eq!(entries.iter().map(|entry| entry.entry.title.as_str()).collect::<Vec<_>>(), ["last", "first"]);
        assert!(entries.iter().all(|entry| !entry.undo_available));
    }

    #[tokio::test]
    async fn journal_failure_rolls_back_completion_and_undo_failure_preserves_both_records() {
        let db = database().await;
        let alice = actor("alice");
        let id = chore(&db, "Chien").await;
        sqlx::raw_sql("CREATE TRIGGER refuse_journal BEFORE INSERT ON chore_log_entries BEGIN SELECT RAISE(ABORT, 'test'); END").execute(&db).await.unwrap();
        assert!(complete(&db, &id, &alice, today(), today(), time()).await.is_err());
        let (count,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM chore_completions").fetch_one(&db).await.unwrap();
        assert_eq!(count, 0);
        let next = { let mut conn = db.acquire().await.unwrap(); row(&mut conn, &id).await.unwrap().next_due };
        assert_eq!(next, today());
        sqlx::query("DROP TRIGGER refuse_journal").execute(&db).await.unwrap();
        complete(&db, &id, &alice, today(), today(), time()).await.unwrap();
        let completion = logged(&db, &alice).await[0].entry.completion_id.clone().unwrap();
        sqlx::raw_sql("CREATE TRIGGER refuse_undo BEFORE UPDATE OF undone_at ON chore_log_entries BEGIN SELECT RAISE(ABORT, 'test'); END").execute(&db).await.unwrap();
        assert!(undo(&db, &id, &alice, &completion, today(), time(), tz()).await.is_err());
        assert_eq!(logged(&db, &alice).await.len(), 1);
        let (count,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM chore_completions").fetch_one(&db).await.unwrap();
        assert_eq!(count, 1);
    }

    #[tokio::test]
    async fn migration_backfills_previous_completions_once_without_changing_attribution_or_time() {
        let options = sqlx::sqlite::SqliteConnectOptions::new().filename(":memory:").foreign_keys(true);
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect_with(options).await.unwrap();
        for migration in sqlx::migrate!("./migrations").iter().filter(|migration| migration.version < 14) {
            sqlx::raw_sql(migration.sql.clone()).execute(&db).await.unwrap();
        }
        seed(&db).await;
        let id = chore(&db, "Ancienne tâche").await;
        sqlx::query("INSERT INTO chore_completions (id, chore_id, due_date, next_due_after, schedule_version, user_id, completed_at) VALUES ('old', ?, '2026-12-04', '2026-12-05', 1, 'alice', ?)")
            .bind(id).bind(time()).execute(&db).await.unwrap();
        sqlx::raw_sql(include_str!("../../migrations/0014_chore_journal.sql")).execute(&db).await.unwrap();
        let entries = logged(&db, &actor("alice")).await;
        assert_eq!(entries.len(), 1);
        assert_eq!(entries[0].entry.title, "Ancienne tâche");
        assert_eq!(entries[0].entry.user_id.as_deref(), Some("alice"));
        assert_eq!(entries[0].entry.completed_at, time());
        assert_eq!(entries[0].entry.completion_id.as_deref(), Some("old"));
        let fresh = database().await;
        let id = chore(&fresh, "Courante").await;
        complete(&fresh, &id, &actor("alice"), today(), today(), time()).await.unwrap();
        sqlx::migrate!("./migrations").run(&fresh).await.unwrap();
        assert_eq!(logged(&fresh, &actor("alice")).await.len(), 1);
    }

    #[tokio::test]
    async fn concurrent_retries_create_one_entry_but_distinct_intents_still_record_each_action() {
        let dir = std::env::temp_dir().join(format!("home-quick-log-{}", new_id()));
        std::fs::create_dir_all(&dir).unwrap();
        let options = sqlx::sqlite::SqliteConnectOptions::new().filename(dir.join("test.db")).create_if_missing(true)
            .foreign_keys(true).journal_mode(sqlx::sqlite::SqliteJournalMode::Wal).busy_timeout(std::time::Duration::from_secs(5));
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(4).connect_with(options).await.unwrap();
        sqlx::migrate!("./migrations").run(&db).await.unwrap(); seed(&db).await;
        let alice = actor("alice");
        let (a, b) = tokio::join!(
            record_quick(&db, &alice, quick("Poubelles", "same"), time()),
            record_quick(&db, &alice, quick("Poubelles", "same"), time()),
        );
        let a = a.unwrap(); let b = b.unwrap();
        assert_eq!(a.0, b.0);
        assert_eq!(usize::from(a.1) + usize::from(b.1), 1);
        assert_eq!(logged(&db, &alice).await.len(), 1);
        assert!(record_quick(&db, &alice, quick("Poubelles", "another"), time()).await.unwrap().1);
        assert_eq!(logged(&db, &alice).await.len(), 2);
        db.close().await; std::fs::remove_dir_all(dir).unwrap();
    }
}
