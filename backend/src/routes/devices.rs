//! Appareils connectés : enregistrement par un admin (clé générée), publication d'état par l'appareil,
//! actions déclenchées depuis l'appli et transmises à l'appareil (file de commandes).
//!
//! Protocole appareil (HTTP, `Authorization: Bearer dev_…`) :
//!   POST /api/device/report          {"state": {...}} ou un objet JSON plat → {"commands": [{id, action, payload}]}
//!   POST /api/device/commands/{id}/ack {"ok": true, "result": "…"}
//! L'appareil appelle /report périodiquement (ex. toutes les 10 à 30 s) : c'est à la fois le battement
//! de cœur, la publication d'état et la récupération des commandes en attente.

use axum::{
    Json, Router,
    body::Bytes,
    extract::{DefaultBodyLimit, FromRequestParts, Path, Query, State},
    http::{HeaderMap, StatusCode, request::Parts},
    routing::{get, patch, post},
};
use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::FromRow;

use crate::{
    auth::{AdminUser, CurrentUser},
    error::{AppError, AppResult},
    state::AppState,
    routes::iot_alerts::{self, AlertRule},
    util::{log_activity, new_id, now, opt, required, sha256_hex},
};

pub const DEVICE_TOKEN_PREFIX: &str = "dev_";
/// Sans nouvelles depuis ce délai, l'appareil est affiché hors ligne.
const ONLINE_WINDOW_SECS: i64 = 180;
/// Une commande non récupérée dans ce délai expire (pas d'action surprise des heures plus tard).
const COMMAND_TTL_MIN: i64 = 10;
const MAX_STATE_BYTES: usize = 16 * 1024;
pub const KINDS: &[&str] = &["pool", "garden", "solar", "sensor", "switch", "light", "heating", "camera", "other"];

pub fn device_router() -> Router<AppState> {
    Router::new()
        .route("/device/report", post(report).layer(DefaultBodyLimit::max(MAX_STATE_BYTES)))
        .route("/device/commands/{id}/ack", post(ack))
}

pub fn member_router() -> Router<AppState> {
    Router::new()
        .route("/devices", get(list_devices))
        .route("/devices/{id}/actions/{key}", post(run_action))
        .route("/devices/{id}/commands", get(device_commands))
        .route("/devices/{id}/history", get(history))
}

pub fn admin_router() -> Router<AppState> {
    Router::new()
        .route("/devices", get(admin_list).post(admin_create))
        .route("/devices/{id}", patch(admin_update).delete(admin_delete))
        .route("/devices/{id}/token", post(admin_rotate_token))
}

// --- Modèle ---------------------------------------------------------------------------------

#[derive(Serialize, Deserialize, Clone)]
pub struct DeviceAction {
    pub key: String,
    pub label: String,
    /// JSON transmis à l'appareil avec la commande (facultatif).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub payload: Option<Value>,
    /// Demander confirmation dans l'appli avant d'envoyer.
    #[serde(default)]
    pub confirm: bool,
}

#[derive(FromRow)]
struct DeviceRow {
    id: String,
    name: String,
    kind: String,
    description: Option<String>,
    token_prefix: String,
    actions: String,
    alert_rules: String,
    disabled: bool,
    last_seen_at: Option<DateTime<Utc>>,
    last_ip: Option<String>,
    last_state: Option<String>,
    created_at: DateTime<Utc>,
}

#[derive(Serialize)]
pub struct Device {
    id: String,
    name: String,
    kind: String,
    description: Option<String>,
    actions: Vec<DeviceAction>,
    alert_rules: Vec<AlertRule>,
    online: bool,
    last_seen_at: Option<DateTime<Utc>>,
    last_state: Option<Value>,
    disabled: bool,
    created_at: DateTime<Utc>,
    // Champs admin seulement.
    #[serde(skip_serializing_if = "Option::is_none")]
    token_prefix: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    last_ip: Option<String>,
}

impl DeviceRow {
    fn into_device(self, admin: bool) -> Device {
        Device {
            online: !self.disabled && self.last_seen_at.is_some_and(|t| now() - t < Duration::seconds(ONLINE_WINDOW_SECS)),
            actions: serde_json::from_str(&self.actions).unwrap_or_default(),
            alert_rules: serde_json::from_str(&self.alert_rules).unwrap_or_default(),
            last_state: self.last_state.and_then(|s| serde_json::from_str(&s).ok()),
            token_prefix: admin.then_some(self.token_prefix),
            last_ip: if admin { self.last_ip } else { None },
            id: self.id,
            name: self.name,
            kind: self.kind,
            description: self.description,
            last_seen_at: self.last_seen_at,
            disabled: self.disabled,
            created_at: self.created_at,
        }
    }
}

const DEVICE_SELECT: &str = "SELECT id, name, kind, description, token_prefix, actions, alert_rules, disabled, last_seen_at, last_ip, last_state, created_at FROM devices";

async fn fetch_row(s: &AppState, id: &str) -> AppResult<DeviceRow> {
    sqlx::query_as("SELECT id, name, kind, description, token_prefix, actions, alert_rules, disabled, last_seen_at, last_ip, last_state, created_at FROM devices WHERE id = ?")
        .bind(id)
        .fetch_optional(&s.db)
        .await?
        .ok_or_else(|| AppError::not_found("Appareil introuvable"))
}

#[derive(Serialize, FromRow)]
pub struct Command {
    id: String,
    device_id: String,
    action: String,
    payload: Option<String>,
    status: String,
    result: Option<String>,
    requested_by_name: Option<String>,
    created_at: DateTime<Utc>,
    delivered_at: Option<DateTime<Utc>>,
    completed_at: Option<DateTime<Utc>>,
}

// --- API appareil -----------------------------------------------------------------------------

/// Appareil authentifié par sa clé `dev_…`.
pub struct DeviceAuth {
    id: String,
    name: String,
}

impl FromRequestParts<AppState> for DeviceAuth {
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, s: &AppState) -> AppResult<Self> {
        let token = parts
            .headers
            .get(axum::http::header::AUTHORIZATION)
            .and_then(|h| h.to_str().ok())
            .and_then(|h| h.strip_prefix("Bearer "))
            .map(str::trim)
            .filter(|t| t.starts_with(DEVICE_TOKEN_PREFIX))
            .ok_or_else(|| AppError::unauthorized("Clé d'appareil manquante (Authorization: Bearer dev_…)"))?;
        let row: Option<(String, String)> = sqlx::query_as("SELECT id, name FROM devices WHERE token_hash = ? AND disabled = 0")
            .bind(sha256_hex(token))
            .fetch_optional(&s.db)
            .await?;
        let (id, name) = row.ok_or_else(|| AppError::unauthorized("Clé d'appareil invalide ou appareil désactivé"))?;
        Ok(DeviceAuth { id, name })
    }
}

fn client_ip(h: &HeaderMap) -> Option<String> {
    h.get("cf-connecting-ip")
        .or_else(|| h.get("x-forwarded-for"))
        .and_then(|v| v.to_str().ok())
        .map(|v| v.split(',').next().unwrap_or("").trim().chars().take(64).collect())
}

/// Les ESP peuvent omettre Content-Type : un corps présent doit toujours être décodé ou rejeté.
fn report_state(body: &[u8]) -> AppResult<Option<String>> {
    if body.len() > MAX_STATE_BYTES {
        return Err(AppError::new(StatusCode::PAYLOAD_TOO_LARGE, "Rapport trop volumineux (16 Ko max)"));
    }
    if body.is_empty() {
        return Ok(None);
    }
    let value: Value = serde_json::from_slice(body).map_err(|_| AppError::bad_request("Rapport JSON invalide"))?;
    let Value::Object(mut fields) = value else {
        return Err(AppError::bad_request("Le rapport doit être un objet JSON"));
    };
    let state = match fields.remove("state") {
        Some(Value::Object(nested)) => {
            // Conserve device/event/uptime… ; l'état explicite prime en cas de collision.
            fields.extend(nested);
            Value::Object(fields)
        }
        Some(value) if !value.is_null() => {
            if fields.is_empty() {
                // Compatibilité avec les anciens rapports enveloppés (tableau, nombre, booléen…).
                value
            } else {
                // Une valeur non objet ne se fusionne pas : on garde son enveloppe et les métadonnées.
                fields.insert("state".into(), value);
                Value::Object(fields)
            }
        }
        _ if fields.is_empty() => return Ok(None),
        _ => Value::Object(fields),
    };
    Ok(Some(serde_json::to_string(&state).map_err(AppError::internal)?))
}

async fn report(State(s): State<AppState>, dev: DeviceAuth, headers: HeaderMap, body: Bytes) -> AppResult<Json<Value>> {
    let state = report_state(&body)?;

    sqlx::query("UPDATE devices SET last_seen_at = ?, last_ip = ?, last_state = COALESCE(?, last_state) WHERE id = ?")
        .bind(now())
        .bind(client_ip(&headers))
        .bind(&state)
        .bind(&dev.id)
        .execute(&s.db)
        .await?;
    if let Some(st) = &state {
        sqlx::query("INSERT INTO device_states (device_id, state, created_at) VALUES (?, ?, ?)")
            .bind(&dev.id)
            .bind(st)
            .bind(now())
            .execute(&s.db)
            .await?;
        iot_alerts::process_report(&s, &dev.id, &dev.name, st).await?;
    }

    // Commandes en attente récentes → livrées.
    let cutoff = now() - Duration::minutes(COMMAND_TTL_MIN);
    sqlx::query("UPDATE device_commands SET status = 'expired' WHERE device_id = ? AND status = 'pending' AND created_at < ?")
        .bind(&dev.id)
        .bind(cutoff)
        .execute(&s.db)
        .await?;
    let pending: Vec<(String, String, Option<String>)> = sqlx::query_as(
        "SELECT id, action, payload FROM device_commands WHERE device_id = ? AND status = 'pending' ORDER BY created_at",
    )
    .bind(&dev.id)
    .fetch_all(&s.db)
    .await?;
    for (id, _, _) in &pending {
        sqlx::query("UPDATE device_commands SET status = 'delivered', delivered_at = ? WHERE id = ?")
            .bind(now())
            .bind(id)
            .execute(&s.db)
            .await?;
    }
    let commands: Vec<Value> = pending
        .into_iter()
        .map(|(id, action, payload)| {
            json!({ "id": id, "action": action, "payload": payload.and_then(|p| serde_json::from_str::<Value>(&p).ok()) })
        })
        .collect();
    Ok(Json(json!({ "ok": true, "device": dev.name, "state_received": state.is_some(), "commands": commands })))
}

#[derive(Deserialize)]
struct AckInput {
    #[serde(default = "yes")]
    ok: bool,
    result: Option<String>,
}
fn yes() -> bool {
    true
}

async fn ack(State(s): State<AppState>, dev: DeviceAuth, Path(id): Path<String>, Json(b): Json<AckInput>) -> AppResult<StatusCode> {
    let r = sqlx::query(
        "UPDATE device_commands SET status = ?, result = ?, completed_at = ? WHERE id = ? AND device_id = ? AND status IN ('pending', 'delivered')",
    )
    .bind(if b.ok { "done" } else { "failed" })
    .bind(b.result.map(|r| r.chars().take(500).collect::<String>()))
    .bind(now())
    .bind(&id)
    .bind(&dev.id)
    .execute(&s.db)
    .await?;
    if r.rows_affected() == 0 {
        return Err(AppError::not_found("Commande inconnue ou déjà terminée"));
    }
    Ok(StatusCode::NO_CONTENT)
}

// --- API membres -------------------------------------------------------------------------------

async fn list_devices(State(s): State<AppState>, _u: CurrentUser) -> AppResult<Json<Vec<Device>>> {
    let rows: Vec<DeviceRow> =
        sqlx::query_as("SELECT id, name, kind, description, token_prefix, actions, alert_rules, disabled, last_seen_at, last_ip, last_state, created_at FROM devices WHERE disabled = 0 ORDER BY name")
            .fetch_all(&s.db)
            .await?;
    Ok(Json(rows.into_iter().map(|r| r.into_device(false)).collect()))
}

async fn run_action(
    State(s): State<AppState>,
    u: CurrentUser,
    Path((id, key)): Path<(String, String)>,
) -> AppResult<Json<Command>> {
    let d = fetch_row(&s, &id).await?;
    crate::ensure!(!d.disabled, "Appareil désactivé");
    let actions: Vec<DeviceAction> = serde_json::from_str(&d.actions).unwrap_or_default();
    let action = actions.into_iter().find(|a| a.key == key).ok_or_else(|| AppError::not_found("Action inconnue pour cet appareil"))?;
    let cmd_id = new_id();
    sqlx::query("INSERT INTO device_commands (id, device_id, action, payload, requested_by, created_at) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(&cmd_id)
        .bind(&id)
        .bind(&action.key)
        .bind(action.payload.as_ref().map(|p| p.to_string()))
        .bind(&u.id)
        .bind(now())
        .execute(&s.db)
        .await?;
    log_activity(&s.db, Some(&u.id), "device", &format!("a lancé « {} » sur {}", action.label, d.name), Some(&id)).await;
    Ok(Json(fetch_command(&s, &cmd_id).await?))
}

async fn fetch_command(s: &AppState, id: &str) -> AppResult<Command> {
    Ok(sqlx::query_as(
        "SELECT c.id, c.device_id, c.action, c.payload, c.status, c.result, u.name AS requested_by_name, c.created_at,
           c.delivered_at, c.completed_at
         FROM device_commands c LEFT JOIN users u ON u.id = c.requested_by WHERE c.id = ?",
    )
    .bind(id)
    .fetch_one(&s.db)
    .await?)
}

async fn device_commands(State(s): State<AppState>, _u: CurrentUser, Path(id): Path<String>) -> AppResult<Json<Vec<Command>>> {
    // Les commandes jamais récupérées passent à « expirée » même si l'appareil ne se reconnecte pas.
    sqlx::query("UPDATE device_commands SET status = 'expired' WHERE device_id = ? AND status = 'pending' AND created_at < ?")
        .bind(&id)
        .bind(now() - Duration::minutes(COMMAND_TTL_MIN))
        .execute(&s.db)
        .await?;
    Ok(Json(
        sqlx::query_as(
            "SELECT c.id, c.device_id, c.action, c.payload, c.status, c.result, u.name AS requested_by_name, c.created_at,
               c.delivered_at, c.completed_at
             FROM device_commands c LEFT JOIN users u ON u.id = c.requested_by
             WHERE c.device_id = ? ORDER BY c.created_at DESC LIMIT 20",
        )
        .bind(&id)
        .fetch_all(&s.db)
        .await?,
    ))
}

#[derive(Deserialize)]
struct HistoryQuery {
    hours: Option<i64>,
}

const HISTORY_SQL: &str = "SELECT state, created_at FROM (
    SELECT id, state, created_at FROM device_states WHERE device_id = ? AND created_at >= ?
    ORDER BY created_at DESC, id DESC LIMIT 5000
) ORDER BY created_at, id";

async fn history(State(s): State<AppState>, _u: CurrentUser, Path(id): Path<String>, Query(q): Query<HistoryQuery>) -> AppResult<Json<Vec<Value>>> {
    let since = now() - Duration::hours(q.hours.unwrap_or(24).clamp(1, 24 * 30));
    let rows: Vec<(String, DateTime<Utc>)> =
        sqlx::query_as(HISTORY_SQL)
            .bind(&id)
            .bind(since)
            .fetch_all(&s.db)
            .await?;
    Ok(Json(
        rows.into_iter()
            .map(|(st, at)| json!({ "at": at, "state": serde_json::from_str::<Value>(&st).unwrap_or(Value::Null) }))
            .collect(),
    ))
}

// --- API admin ----------------------------------------------------------------------------------

async fn admin_list(State(s): State<AppState>, _a: AdminUser) -> AppResult<Json<Vec<Device>>> {
    let rows: Vec<DeviceRow> = sqlx::query_as(sqlx::AssertSqlSafe(format!("{DEVICE_SELECT} ORDER BY name"))).fetch_all(&s.db).await?;
    Ok(Json(rows.into_iter().map(|r| r.into_device(true)).collect()))
}

#[derive(Deserialize)]
struct DeviceInput {
    name: Option<String>,
    kind: Option<String>,
    description: Option<String>,
    actions: Option<Vec<DeviceAction>>,
    alert_rules: Option<Vec<AlertRule>>,
    disabled: Option<bool>,
}

fn validate_actions(actions: Vec<DeviceAction>) -> AppResult<String> {
    crate::ensure!(actions.len() <= 30, "30 actions maximum");
    let mut seen = std::collections::HashSet::new();
    let mut clean = Vec::new();
    for a in actions {
        let key = a.key.trim().to_lowercase();
        crate::ensure!(
            (1..=32).contains(&key.len()) && key.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-'),
            format!("Clé d'action invalide « {key} » (lettres, chiffres, _ et -)")
        );
        crate::ensure!(seen.insert(key.clone()), format!("Clé d'action en double : {key}"));
        let label = required(&a.label, "libellé de l'action", 40)?;
        if let Some(p) = &a.payload {
            crate::ensure!(p.to_string().len() <= 2048, "Données d'action trop volumineuses");
        }
        clean.push(DeviceAction { key, label, payload: a.payload, confirm: a.confirm });
    }
    serde_json::to_string(&clean).map_err(AppError::internal)
}

fn new_token(s: &AppState) -> (String, String, String) {
    let token = format!("{DEVICE_TOKEN_PREFIX}{}", s.new_token());
    let prefix = token[..12].to_string();
    let hash = sha256_hex(&token);
    (token, prefix, hash)
}

async fn admin_create(State(s): State<AppState>, AdminUser(a): AdminUser, Json(b): Json<DeviceInput>) -> AppResult<Json<Value>> {
    let name = required(b.name.as_deref().unwrap_or(""), "nom", 60)?;
    let kind = b.kind.unwrap_or_else(|| "other".into());
    crate::ensure!(KINDS.contains(&kind.as_str()), "Type d'appareil inconnu");
    let actions = validate_actions(b.actions.unwrap_or_default())?;
    let alert_rules = iot_alerts::validate_rules(b.alert_rules.unwrap_or_default())?;
    let (token, prefix, hash) = new_token(&s);
    let id = new_id();
    sqlx::query(
        "INSERT INTO devices (id, name, kind, description, token_hash, token_prefix, actions, alert_rules, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&name)
    .bind(&kind)
    .bind(opt(b.description))
    .bind(hash)
    .bind(prefix)
    .bind(actions)
    .bind(alert_rules)
    .bind(now())
    .execute(&s.db)
    .await?;
    log_activity(&s.db, Some(&a.id), "admin", &format!("a enregistré l'appareil {name}"), Some(&id)).await;
    // La clé en clair n'est renvoyée qu'ici (et à la régénération).
    Ok(Json(json!({ "id": id, "token": token })))
}

async fn admin_update(
    State(s): State<AppState>,
    _a: AdminUser,
    Path(id): Path<String>,
    Json(b): Json<DeviceInput>,
) -> AppResult<StatusCode> {
    let d = fetch_row(&s, &id).await?;
    let name = match b.name {
        Some(n) => required(&n, "nom", 60)?,
        None => d.name,
    };
    let kind = b.kind.unwrap_or(d.kind);
    crate::ensure!(KINDS.contains(&kind.as_str()), "Type d'appareil inconnu");
    let actions = match b.actions {
        Some(a) => validate_actions(a)?,
        None => d.actions,
    };
    let alert_rules = match b.alert_rules {
        Some(rules) => iot_alerts::validate_rules(rules)?,
        None => d.alert_rules,
    };
    sqlx::query("UPDATE devices SET name = ?, kind = ?, description = ?, actions = ?, alert_rules = ?, disabled = ? WHERE id = ?")
        .bind(name)
        .bind(kind)
        .bind(if b.description.is_some() { opt(b.description) } else { d.description })
        .bind(actions)
        .bind(alert_rules)
        .bind(b.disabled.unwrap_or(d.disabled))
        .bind(&id)
        .execute(&s.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn admin_rotate_token(State(s): State<AppState>, AdminUser(a): AdminUser, Path(id): Path<String>) -> AppResult<Json<Value>> {
    let d = fetch_row(&s, &id).await?;
    let (token, prefix, hash) = new_token(&s);
    sqlx::query("UPDATE devices SET token_hash = ?, token_prefix = ? WHERE id = ?")
        .bind(hash)
        .bind(prefix)
        .bind(&id)
        .execute(&s.db)
        .await?;
    log_activity(&s.db, Some(&a.id), "admin", &format!("a régénéré la clé de {}", d.name), Some(&id)).await;
    Ok(Json(json!({ "id": id, "token": token })))
}

async fn admin_delete(State(s): State<AppState>, AdminUser(a): AdminUser, Path(id): Path<String>) -> AppResult<StatusCode> {
    let d = fetch_row(&s, &id).await?;
    sqlx::query("DELETE FROM devices WHERE id = ?").bind(&id).execute(&s.db).await?;
    log_activity(&s.db, Some(&a.id), "admin", &format!("a supprimé l'appareil {}", d.name), None).await;
    Ok(StatusCode::NO_CONTENT)
}

/// Nettoyage : historique d'état > 30 jours.
pub async fn cleanup(s: &AppState) {
    let _ = sqlx::query("DELETE FROM device_states WHERE created_at < ?").bind(now() - Duration::days(30)).execute(&s.db).await;
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{body::Body, extract::FromRequest, handler::Handler, http::Request};

    fn decoded(body: &str) -> Value {
        serde_json::from_str(&report_state(body.as_bytes()).unwrap().expect("un état reçu")).unwrap()
    }

    #[test]
    fn flat_firmware_report_keeps_event_pump_state_and_uptime() {
        let body = r#"{"device":"pompe-douche","event":"high_water","pump_on":true,"uptime_s":98765}"#;
        assert_eq!(decoded(body), json!({
            "device": "pompe-douche", "event": "high_water", "pump_on": true, "uptime_s": 98765,
        }));
    }

    #[test]
    fn wrapped_state_keeps_metadata_and_nested_values_win_collisions() {
        let body = r#"{"device":"pompe-douche","event":"high_water","pump_on":false,"state":{"pump_on":true,"uptime_s":123,"water":{"high":true}}}"#;
        assert_eq!(decoded(body), json!({
            "device": "pompe-douche", "event": "high_water", "pump_on": true, "uptime_s": 123,
            "water": { "high": true },
        }));
        assert_eq!(decoded(r#"{"state":{"poolTemp":24.5}}"#), json!({ "poolTemp": 24.5 }));
    }

    #[test]
    fn legacy_wrapped_values_remain_supported_without_losing_metadata() {
        for value in [json!([1, 2]), json!(false), json!(42), json!("ready")] {
            assert_eq!(decoded(&json!({ "state": value }).to_string()), value);
            let with_metadata = json!({ "device": "legacy", "event": "snapshot", "state": value });
            assert_eq!(decoded(&with_metadata.to_string()), with_metadata);
        }
    }

    #[test]
    fn heartbeat_is_distinct_from_an_explicit_empty_state() {
        for body in ["", "{}", r#"{"state":null}"#] {
            assert!(report_state(body.as_bytes()).unwrap().is_none(), "{body}");
        }
        assert_eq!(decoded(r#"{"state":{}}"#), json!({}));
        assert_eq!(decoded(r#"{"state":null,"device":"pompe-douche","event":"heartbeat"}"#), json!({
            "device": "pompe-douche", "event": "heartbeat",
        }));
    }

    #[test]
    fn invalid_json_or_non_object_reports_are_bad_requests() {
        for body in ["not json", "{", "[]", "null", "true", "123", "\"hello\"", " ", "{\"pump_on\":true} trailing"] {
            let error = report_state(body.as_bytes()).unwrap_err();
            assert_eq!(error.status, StatusCode::BAD_REQUEST, "{body}");
        }
    }

    fn request(body: impl Into<Body>, content_type: Option<&str>) -> Request<Body> {
        let mut builder = Request::builder().method("POST").uri("/api/device/report");
        if let Some(content_type) = content_type {
            builder = builder.header("content-type", content_type);
        }
        builder.body(body.into()).unwrap()
    }

    #[tokio::test]
    async fn report_body_is_read_even_when_firmware_omits_json_content_type() {
        for content_type in [None, Some("text/plain"), Some("application/json")] {
            let bytes = Bytes::from_request(request(r#"{"event":"high_water","pump_on":true}"#, content_type), &()).await.unwrap();
            let state: Value = serde_json::from_str(&report_state(&bytes).unwrap().unwrap()).unwrap();
            assert_eq!(state, json!({ "event": "high_water", "pump_on": true }));
        }
        let bytes = Bytes::from_request(request("{broken", None), &()).await.unwrap();
        assert_eq!(report_state(&bytes).unwrap_err().status, StatusCode::BAD_REQUEST);
    }

    #[tokio::test]
    async fn report_size_is_bounded_before_parsing_even_without_content_type() {
        let body = format!(r#"{{"x":"{}"}}"#, "x".repeat(MAX_STATE_BYTES - r#"{"x":""}"#.len()));
        assert_eq!(body.len(), MAX_STATE_BYTES);
        let bytes = Bytes::from_request(request(body.clone(), None), &()).await.unwrap();
        assert!(report_state(&bytes).unwrap().is_some());
        let too_large = format!("{body} ");
        // Applique la vraie couche Axum : insérer le type public dans extensions ne suffit pas.
        let handler = (|_body: Bytes| async { StatusCode::OK }).layer(DefaultBodyLimit::max(MAX_STATE_BYTES));
        let response = handler.call(request(too_large.clone(), None), ()).await;
        assert_eq!(response.status(), StatusCode::PAYLOAD_TOO_LARGE);
        assert_eq!(report_state(too_large.as_bytes()).unwrap_err().status, StatusCode::PAYLOAD_TOO_LARGE);
    }

    #[tokio::test]
    async fn history_keeps_latest_5000_states_in_chronological_order() {
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        sqlx::migrate!("./migrations").run(&db).await.unwrap();
        for id in ["pump", "other"] {
            sqlx::query("INSERT INTO devices (id, name, token_hash, token_prefix, created_at) VALUES (?1, ?1, ?1, ?1, ?2)")
                .bind(id).bind("2026-12-01T00:00:00Z").execute(&db).await.unwrap();
        }
        let start = DateTime::parse_from_rfc3339("2026-12-01T00:00:00Z").unwrap().with_timezone(&Utc);
        let mut transaction = db.begin().await.unwrap();
        for sequence in 0..5003 {
            // Deux mesures dans la même seconde : leur id départage aussi la limite et l'ordre.
            sqlx::query("INSERT INTO device_states (device_id, state, created_at) VALUES (?, ?, ?)")
                .bind("pump").bind(json!({ "sequence": sequence }).to_string()).bind(start + Duration::seconds(sequence / 2))
                .execute(&mut *transaction).await.unwrap();
        }
        for (device_id, at) in [("other", start + Duration::days(1)), ("pump", start - Duration::days(1))] {
            sqlx::query("INSERT INTO device_states (device_id, state, created_at) VALUES (?, ?, ?)")
                .bind(device_id).bind(r#"{"sequence":99999}"#).bind(at).execute(&mut *transaction).await.unwrap();
        }
        transaction.commit().await.unwrap();
        let rows: Vec<(String, DateTime<Utc>)> = sqlx::query_as(HISTORY_SQL).bind("pump").bind(start).fetch_all(&db).await.unwrap();
        assert_eq!(rows.len(), 5000);
        let sequences: Vec<i64> = rows.iter().map(|(state, _)| serde_json::from_str::<Value>(state).unwrap()["sequence"].as_i64().unwrap()).collect();
        assert_eq!(sequences, (3..5003).collect::<Vec<_>>());
        assert!(rows.windows(2).all(|pair| pair[0].1 <= pair[1].1));
    }
}
