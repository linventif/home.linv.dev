//! Alertes génériques déclenchées par l'événement d'un rapport d'appareil.
//! Une répétition enrichit l'incident ouvert ; seule une résolution humaine autorise une nouvelle alerte.

use axum::{Json, Router, extract::{Path, State}, http::StatusCode, routing::{get, post}};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::FromRow;

use crate::{
    auth::CurrentUser,
    error::{AppError, AppResult},
    push::{self, Payload},
    state::{AppState, Db},
    util::{log_activity, new_id, now, required},
};

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct AlertRule {
    pub event: String,
    pub title: String,
    #[serde(default)]
    pub body: String,
    #[serde(default = "enabled_by_default")]
    pub enabled: bool,
}

fn enabled_by_default() -> bool { true }

pub fn validate_rules(rules: Vec<AlertRule>) -> AppResult<String> {
    crate::ensure!(rules.len() <= 20, "20 règles d'alerte maximum");
    let mut events = std::collections::HashSet::new();
    let mut clean = Vec::with_capacity(rules.len());
    for mut rule in rules {
        rule.event = required(&rule.event, "événement d'alerte", 64)?;
        crate::ensure!(rule.event.bytes().all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-' | b'.')),
            "Événement d'alerte invalide (lettres ASCII, chiffres, _, - et .)");
        crate::ensure!(events.insert(rule.event.clone()), "Événement d'alerte en double");
        rule.title = required(&rule.title, "titre de l'alerte", 120)?;
        rule.body = rule.body.trim().to_string();
        crate::ensure!(rule.body.chars().count() <= 1000, "Le texte de l'alerte est trop long (1000 caractères max)");
        clean.push(rule);
    }
    serde_json::to_string(&clean).map_err(AppError::internal)
}

#[derive(Debug, Serialize, FromRow)]
struct Alert {
    id: String,
    device_id: String,
    device_name: String,
    event: String,
    title: String,
    body: String,
    trigger_count: i64,
    last_triggered_at: DateTime<Utc>,
    created_at: DateTime<Utc>,
    resolved_at: Option<DateTime<Utc>>,
    resolved_by: Option<String>,
}

const ALERT_SELECT: &str = "SELECT a.id, a.device_id, d.name AS device_name, a.event, a.title, a.body,
    a.trigger_count, a.last_triggered_at, a.created_at, a.resolved_at, a.resolved_by
    FROM device_alerts a JOIN devices d ON d.id = a.device_id";

pub fn router() -> Router<AppState> {
    Router::new().route("/iot-alerts", get(list)).route("/iot-alerts/{id}/resolve", post(resolve))
}

async fn fetch_alert(db: &Db, id: &str) -> AppResult<Alert> {
    sqlx::query_as(sqlx::AssertSqlSafe(format!("{ALERT_SELECT} WHERE a.id = ?")))
        .bind(id).fetch_optional(db).await?.ok_or_else(|| AppError::not_found("Alerte introuvable"))
}

async fn list_stored_alerts(db: &Db) -> AppResult<Vec<Alert>> {
    // Toutes les actives restent visibles même si leur nombre dépasse celui de l'historique.
    // Même instantané pour les deux groupes : une résolution simultanée ne doit pas créer de doublon.
    let mut transaction = db.begin().await?;
    let mut active: Vec<Alert> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "{ALERT_SELECT} WHERE a.resolved_at IS NULL ORDER BY a.last_triggered_at DESC, a.id"
    ))).fetch_all(&mut *transaction).await?;
    let resolved: Vec<Alert> = sqlx::query_as(sqlx::AssertSqlSafe(format!(
        "{ALERT_SELECT} WHERE a.resolved_at IS NOT NULL ORDER BY a.resolved_at DESC, a.id LIMIT 100"
    ))).fetch_all(&mut *transaction).await?;
    transaction.commit().await?;
    active.extend(resolved);
    Ok(active)
}

async fn list(State(s): State<AppState>, _u: CurrentUser) -> AppResult<Json<Vec<Alert>>> {
    Ok(Json(list_stored_alerts(&s.db).await?))
}

async fn resolve_stored_alert(db: &Db, id: &str, user_id: &str) -> AppResult<bool> {
    let changed = sqlx::query("UPDATE device_alerts SET resolved_at = ?, resolved_by = ? WHERE id = ? AND resolved_at IS NULL")
        .bind(now()).bind(user_id).bind(id).execute(db).await?.rows_affected() != 0;
    if !changed {
        fetch_alert(db, id).await?;
    }
    Ok(changed)
}

async fn resolve(State(s): State<AppState>, u: CurrentUser, Path(id): Path<String>) -> AppResult<StatusCode> {
    let alert = fetch_alert(&s.db, &id).await?;
    if resolve_stored_alert(&s.db, &id, &u.id).await? {
        log_activity(&s.db, Some(&u.id), "iot_alert", &format!("a résolu l'alerte « {} » ({})", alert.title, alert.device_name), Some(&id)).await;
    }
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug)]
struct NewAlert {
    id: String,
    title: String,
    body: String,
    user_ids: Vec<String>,
}

impl NewAlert {
    fn payload(&self, device_name: &str) -> Payload {
        Payload {
            title: format!("🚨 {}", self.title),
            body: if self.body.is_empty() { device_name.to_string() } else { format!("{device_name} · {}", self.body) },
            url: format!("/#iot-alert-{}", self.id),
            tag: format!("iot-alert:{}", self.id),
        }
    }
}

/// Renvoie une intention de push seulement pour une création, après commit de l'incident.
async fn record_report(db: &Db, device_id: &str, state: &Value) -> AppResult<Option<NewAlert>> {
    let Some(event) = state.as_object().and_then(|object| object.get("event")).and_then(Value::as_str) else { return Ok(None) };
    let config: Option<(String,)> = sqlx::query_as("SELECT alert_rules FROM devices WHERE id = ? AND disabled = 0")
        .bind(device_id).fetch_optional(db).await?;
    let Some((rules,)) = config else { return Ok(None) };
    let rules: Vec<AlertRule> = serde_json::from_str(&rules).map_err(AppError::internal)?;
    let Some(rule) = rules.into_iter().find(|rule| rule.enabled && rule.event == event) else { return Ok(None) };
    let candidate = new_id();
    let at = now();
    let mut transaction = db.begin().await?;
    let (id, title, body): (String, String, String) = sqlx::query_as(
        "INSERT INTO device_alerts (id, device_id, event, title, body, trigger_count, last_triggered_at, created_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?)
         ON CONFLICT(device_id, event) WHERE resolved_at IS NULL DO UPDATE SET
           trigger_count = device_alerts.trigger_count + 1,
           last_triggered_at = MAX(device_alerts.last_triggered_at, excluded.last_triggered_at)
         RETURNING id, title, body",
    ).bind(&candidate).bind(device_id).bind(event).bind(&rule.title).bind(&rule.body).bind(at).bind(at)
        .fetch_one(&mut *transaction).await?;
    let created = if id == candidate {
        let users: Vec<(String,)> = sqlx::query_as("SELECT id FROM users WHERE disabled = 0 ORDER BY id")
            .fetch_all(&mut *transaction).await?;
        Some(NewAlert { id, title, body, user_ids: users.into_iter().map(|(id,)| id).collect() })
    } else { None };
    transaction.commit().await?;
    Ok(created)
}

/// Appelée uniquement après publication d'un état normalisé et enregistré, jamais pour un heartbeat.
pub async fn process_report(s: &AppState, device_id: &str, device_name: &str, normalized: &str) -> AppResult<()> {
    let state: Value = serde_json::from_str(normalized).map_err(AppError::internal)?;
    if let Some(alert) = record_report(&s.db, device_id, &state).await? {
        let payload = alert.payload(device_name);
        push::notify(s, alert.user_ids, "iot_alert", payload);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn rule() -> AlertRule {
        AlertRule { event: "high_water".into(), title: "Niveau d'eau élevé".into(), body: "Vérifie la douche.".into(), enabled: true }
    }

    struct Fixture { db: Db, dir: std::path::PathBuf }

    impl Fixture {
        async fn new() -> Self {
            let dir = std::env::temp_dir().join(format!("home-iot-alerts-{}", new_id()));
            std::fs::create_dir_all(&dir).unwrap();
            let options = sqlx::sqlite::SqliteConnectOptions::new().filename(dir.join("test.db")).create_if_missing(true)
                .foreign_keys(true).journal_mode(sqlx::sqlite::SqliteJournalMode::Wal)
                .busy_timeout(std::time::Duration::from_secs(5));
            let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(4).connect_with(options).await.unwrap();
            sqlx::migrate!("./migrations").run(&db).await.unwrap();
            for (id, group, disabled) in [("family", "family", false), ("extended", "extended", false), ("disabled", "family", true)] {
                sqlx::query("INSERT INTO users (id, username, name, calendar_token, member_group, disabled, created_at) VALUES (?1, ?1, ?1, ?1, ?2, ?3, ?4)")
                    .bind(id).bind(group).bind(disabled).bind(now()).execute(&db).await.unwrap();
            }
            let rules = validate_rules(vec![rule()]).unwrap();
            for id in ["pump", "other"] {
                sqlx::query("INSERT INTO devices (id, name, token_hash, token_prefix, alert_rules, created_at) VALUES (?1, ?2, ?1, ?1, ?3, ?4)")
                    .bind(id).bind("Pompe Douche").bind(&rules).bind(now()).execute(&db).await.unwrap();
            }
            Self { db, dir }
        }

        async fn close(self) { self.db.close().await; std::fs::remove_dir_all(self.dir).unwrap(); }
    }

    #[test]
    fn configuration_is_normalized_and_enabled_by_default() {
        let input: AlertRule = serde_json::from_value(json!({ "event": " high_water ", "title": " Eau haute ", "body": " Vérifier. " })).unwrap();
        let normalized: Vec<AlertRule> = serde_json::from_str(&validate_rules(vec![input]).unwrap()).unwrap();
        assert_eq!(normalized[0].event, "high_water");
        assert_eq!(normalized[0].title, "Eau haute");
        assert_eq!(normalized[0].body, "Vérifier.");
        assert!(normalized[0].enabled);
        let input: AlertRule = serde_json::from_value(json!({ "event": "sensor.water-high", "title": "Vérifier", "enabled": false })).unwrap();
        assert!(validate_rules(vec![input]).is_ok());
    }

    #[test]
    fn invalid_or_duplicate_configuration_is_rejected() {
        for event in ["", " ", "a b", "a/b", "événement", "danger!"] {
            let mut input = rule(); input.event = event.into();
            assert_eq!(validate_rules(vec![input]).unwrap_err().status, StatusCode::BAD_REQUEST);
        }
        let mut too_long = rule(); too_long.event = "a".repeat(65);
        assert!(validate_rules(vec![too_long]).is_err());
        let mut no_title = rule(); no_title.title = " ".into();
        assert!(validate_rules(vec![no_title]).is_err());
        let mut long_title = rule(); long_title.title = "é".repeat(121);
        assert!(validate_rules(vec![long_title]).is_err());
        let mut long_body = rule(); long_body.body = "é".repeat(1001);
        assert!(validate_rules(vec![long_body]).is_err());
        let mut duplicate = rule(); duplicate.event = " high_water ".into();
        assert!(validate_rules(vec![rule(), duplicate]).is_err());
        assert!(validate_rules((0..21).map(|i| AlertRule { event: format!("event_{i}"), ..rule() }).collect()).is_err());
        let valid = AlertRule { event: "a".repeat(64), title: "é".repeat(120), body: "é".repeat(1000), enabled: true };
        assert!(validate_rules(vec![valid]).is_ok());
    }

    #[tokio::test]
    async fn matching_is_explicit_and_never_automatically_clears_an_incident() {
        let fixture = Fixture::new().await;
        for state in [Value::Null, json!({}), json!(["high_water"]), json!({ "event": 42 }), json!({ "event": "pump_off" }), json!({ "event": "HIGH_WATER" })] {
            assert!(record_report(&fixture.db, "pump", &state).await.unwrap().is_none());
        }
        let created = record_report(&fixture.db, "pump", &json!({ "event": "high_water", "pump_on": true })).await.unwrap().unwrap();
        assert!(record_report(&fixture.db, "pump", &json!({ "event": "pump_off", "pump_on": false })).await.unwrap().is_none());
        assert!(fetch_alert(&fixture.db, &created.id).await.unwrap().resolved_at.is_none());
        let disabled = validate_rules(vec![AlertRule { enabled: false, ..rule() }]).unwrap();
        sqlx::query("UPDATE devices SET alert_rules = ? WHERE id = 'pump'").bind(disabled).execute(&fixture.db).await.unwrap();
        assert!(record_report(&fixture.db, "pump", &json!({ "event": "high_water" })).await.unwrap().is_none());
        assert_eq!(fetch_alert(&fixture.db, &created.id).await.unwrap().trigger_count, 1);
        sqlx::query("UPDATE devices SET alert_rules = ?, disabled = 1 WHERE id = 'pump'")
            .bind(validate_rules(vec![rule()]).unwrap()).execute(&fixture.db).await.unwrap();
        assert!(record_report(&fixture.db, "pump", &json!({ "event": "high_water" })).await.unwrap().is_none());
        fixture.close().await;
    }

    #[tokio::test]
    async fn only_committed_creation_produces_a_push_for_all_active_members() {
        let fixture = Fixture::new().await;
        let state = json!({ "event": "high_water" });
        let created = record_report(&fixture.db, "pump", &state).await.unwrap().unwrap();
        assert_eq!(created.user_ids, ["extended", "family"]);
        let stored = fetch_alert(&fixture.db, &created.id).await.unwrap();
        assert_eq!(stored.trigger_count, 1);
        let payload = created.payload(&stored.device_name);
        assert_eq!(payload.title, "🚨 Niveau d'eau élevé");
        assert_eq!(payload.body, "Pompe Douche · Vérifie la douche.");
        assert_eq!(payload.url, format!("/#iot-alert-{}", stored.id));
        assert_eq!(payload.tag, format!("iot-alert:{}", stored.id));
        assert!(record_report(&fixture.db, "pump", &state).await.unwrap().is_none());
        let repeated = fetch_alert(&fixture.db, &created.id).await.unwrap();
        assert_eq!(repeated.trigger_count, 2);
        assert!(repeated.last_triggered_at >= stored.last_triggered_at);
        fixture.close().await;
    }

    #[tokio::test]
    async fn resolution_is_idempotent_and_next_trigger_creates_a_new_incident() {
        let fixture = Fixture::new().await;
        let state = json!({ "event": "high_water" });
        let first = record_report(&fixture.db, "pump", &state).await.unwrap().unwrap();
        assert!(resolve_stored_alert(&fixture.db, &first.id, "family").await.unwrap());
        let resolved = fetch_alert(&fixture.db, &first.id).await.unwrap();
        assert!(!resolve_stored_alert(&fixture.db, &first.id, "extended").await.unwrap());
        let again = fetch_alert(&fixture.db, &first.id).await.unwrap();
        assert_eq!(again.resolved_at, resolved.resolved_at);
        assert_eq!(again.resolved_by.as_deref(), Some("family"));
        let second = record_report(&fixture.db, "pump", &state).await.unwrap().unwrap();
        assert_ne!(first.id, second.id);
        let listed = list_stored_alerts(&fixture.db).await.unwrap();
        assert_eq!(listed.len(), 2);
        assert_eq!(listed[0].id, second.id);
        assert_eq!(listed[0].trigger_count, 1);
        assert_eq!(listed[1].id, first.id);
        assert_eq!(resolve_stored_alert(&fixture.db, "missing", "family").await.unwrap_err().status, StatusCode::NOT_FOUND);
        fixture.close().await;
    }

    #[tokio::test]
    async fn simultaneous_reports_and_resolutions_remain_unique() {
        let fixture = Fixture::new().await;
        let mut tasks = tokio::task::JoinSet::new();
        for _ in 0..24 {
            let db = fixture.db.clone();
            tasks.spawn(async move { record_report(&db, "pump", &json!({ "event": "high_water" })).await.unwrap() });
        }
        let mut created = Vec::new();
        while let Some(task) = tasks.join_next().await { if let Some(alert) = task.unwrap() { created.push(alert); } }
        assert_eq!(created.len(), 1);
        let alert = fetch_alert(&fixture.db, &created[0].id).await.unwrap();
        assert_eq!(alert.trigger_count, 24);
        assert_eq!(list_stored_alerts(&fixture.db).await.unwrap().len(), 1);
        let mut tasks = tokio::task::JoinSet::new();
        for _ in 0..12 {
            let db = fixture.db.clone(); let id = alert.id.clone();
            tasks.spawn(async move { resolve_stored_alert(&db, &id, "family").await.unwrap() });
        }
        let mut changes = 0;
        while let Some(task) = tasks.join_next().await { changes += i32::from(task.unwrap()); }
        assert_eq!(changes, 1);
        assert!(record_report(&fixture.db, "pump", &json!({ "event": "high_water" })).await.unwrap().is_some());
        fixture.close().await;
    }

    #[tokio::test]
    async fn different_devices_and_events_have_independent_incidents() {
        let fixture = Fixture::new().await;
        let rules = validate_rules(vec![rule(), AlertRule { event: "pump_failure".into(), ..rule() }]).unwrap();
        sqlx::query("UPDATE devices SET alert_rules = ? WHERE id = 'pump'").bind(rules).execute(&fixture.db).await.unwrap();
        let mut ids = std::collections::HashSet::new();
        for (device, event) in [("pump", "high_water"), ("other", "high_water"), ("pump", "pump_failure")] {
            ids.insert(record_report(&fixture.db, device, &json!({ "event": event })).await.unwrap().unwrap().id);
        }
        assert_eq!(ids.len(), 3);
        assert_eq!(list_stored_alerts(&fixture.db).await.unwrap().len(), 3);
        fixture.close().await;
    }

    #[tokio::test]
    async fn history_is_limited_without_hiding_active_alerts() {
        let fixture = Fixture::new().await;
        let base = now() - chrono::Duration::days(1);
        for resolved in [false, true] {
            for index in 0..105 {
                let id = format!("{}_{index}", if resolved { "resolved" } else { "active" });
                let at = base + chrono::Duration::seconds(index);
                sqlx::query("INSERT INTO device_alerts (id, device_id, event, title, body, last_triggered_at, created_at, resolved_at)
                    VALUES (?1, 'pump', ?1, 'Fixture', '', ?2, ?2, ?3)")
                    .bind(id).bind(at).bind(resolved.then_some(at)).execute(&fixture.db).await.unwrap();
            }
        }
        let listed = list_stored_alerts(&fixture.db).await.unwrap();
        assert_eq!(listed.len(), 205);
        assert!(listed[..105].iter().all(|alert| alert.resolved_at.is_none()));
        assert!(listed[105..].iter().all(|alert| alert.resolved_at.is_some()));
        assert_eq!(listed[105].id, "resolved_104");
        assert_eq!(listed.last().unwrap().id, "resolved_5");
        assert!(listed.iter().all(|alert| alert.device_name == "Pompe Douche"));
        fixture.close().await;
    }

    #[tokio::test]
    async fn failed_persistence_never_returns_a_push_intention() {
        let fixture = Fixture::new().await;
        sqlx::query("CREATE TRIGGER fixture_fail BEFORE INSERT ON device_alerts BEGIN SELECT RAISE(FAIL, 'fixture failure'); END")
            .execute(&fixture.db).await.unwrap();
        assert!(record_report(&fixture.db, "pump", &json!({ "event": "high_water" })).await.is_err());
        assert!(list_stored_alerts(&fixture.db).await.unwrap().is_empty());
        fixture.close().await;
    }
}
