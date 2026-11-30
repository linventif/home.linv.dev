//! Appareils connectés : enregistrement par un admin (clé générée), publication d'état par l'appareil,
//! actions déclenchées depuis l'appli et transmises à l'appareil (file de commandes).
//!
//! Protocole appareil (HTTP, `Authorization: Bearer dev_…`) :
//!   POST /api/device/report          {"state": {...}}  → {"commands": [{id, action, payload}]}
//!   POST /api/device/commands/{id}/ack {"ok": true, "result": "…"}
//! L'appareil appelle /report périodiquement (ex. toutes les 10 à 30 s) : c'est à la fois le battement
//! de cœur, la publication d'état et la récupération des commandes en attente.

use axum::{
    Json, Router,
    extract::{FromRequestParts, Path, Query, State},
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
    util::{log_activity, new_id, now, opt, random_token, required, sha256_hex},
};

pub const DEVICE_TOKEN_PREFIX: &str = "dev_";
/// Sans nouvelles depuis ce délai, l'appareil est affiché hors ligne.
const ONLINE_WINDOW_SECS: i64 = 180;
/// Une commande non récupérée dans ce délai expire (pas d'action surprise des heures plus tard).
const COMMAND_TTL_MIN: i64 = 10;
const MAX_STATE_BYTES: usize = 16 * 1024;
pub const KINDS: &[&str] = &["pool", "sensor", "switch", "light", "heating", "camera", "other"];

pub fn device_router() -> Router<AppState> {
    Router::new()
        .route("/device/report", post(report))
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

const DEVICE_SELECT: &str = "SELECT id, name, kind, description, token_prefix, actions, disabled, last_seen_at, last_ip, last_state, created_at FROM devices";

async fn fetch_row(s: &AppState, id: &str) -> AppResult<DeviceRow> {
    sqlx::query_as("SELECT id, name, kind, description, token_prefix, actions, disabled, last_seen_at, last_ip, last_state, created_at FROM devices WHERE id = ?")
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

#[derive(Deserialize, Default)]
struct ReportInput {
    state: Option<Value>,
}

async fn report(State(s): State<AppState>, dev: DeviceAuth, headers: HeaderMap, body: Option<Json<ReportInput>>) -> AppResult<Json<Value>> {
    let input = body.map(|Json(b)| b).unwrap_or_default();
    let state = match input.state {
        Some(v) => {
            let txt = serde_json::to_string(&v).map_err(AppError::internal)?;
            crate::ensure!(txt.len() <= MAX_STATE_BYTES, "État trop volumineux (16 Ko max)");
            Some(txt)
        }
        None => None,
    };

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
    Ok(Json(json!({ "ok": true, "device": dev.name, "commands": commands })))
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
        sqlx::query_as("SELECT id, name, kind, description, token_prefix, actions, disabled, last_seen_at, last_ip, last_state, created_at FROM devices WHERE disabled = 0 ORDER BY name")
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

async fn history(State(s): State<AppState>, _u: CurrentUser, Path(id): Path<String>, Query(q): Query<HistoryQuery>) -> AppResult<Json<Vec<Value>>> {
    let since = now() - Duration::hours(q.hours.unwrap_or(24).clamp(1, 24 * 30));
    let rows: Vec<(String, DateTime<Utc>)> =
        sqlx::query_as("SELECT state, created_at FROM device_states WHERE device_id = ? AND created_at >= ? ORDER BY created_at LIMIT 5000")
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

fn new_token() -> (String, String, String) {
    let token = format!("{DEVICE_TOKEN_PREFIX}{}", random_token());
    let prefix = token[..12].to_string();
    let hash = sha256_hex(&token);
    (token, prefix, hash)
}

async fn admin_create(State(s): State<AppState>, AdminUser(a): AdminUser, Json(b): Json<DeviceInput>) -> AppResult<Json<Value>> {
    let name = required(b.name.as_deref().unwrap_or(""), "nom", 60)?;
    let kind = b.kind.unwrap_or_else(|| "other".into());
    crate::ensure!(KINDS.contains(&kind.as_str()), "Type d'appareil inconnu");
    let actions = validate_actions(b.actions.unwrap_or_default())?;
    let (token, prefix, hash) = new_token();
    let id = new_id();
    sqlx::query(
        "INSERT INTO devices (id, name, kind, description, token_hash, token_prefix, actions, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&name)
    .bind(&kind)
    .bind(opt(b.description))
    .bind(hash)
    .bind(prefix)
    .bind(actions)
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
    sqlx::query("UPDATE devices SET name = ?, kind = ?, description = ?, actions = ?, disabled = ? WHERE id = ?")
        .bind(name)
        .bind(kind)
        .bind(if b.description.is_some() { opt(b.description) } else { d.description })
        .bind(actions)
        .bind(b.disabled.unwrap_or(d.disabled))
        .bind(&id)
        .execute(&s.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn admin_rotate_token(State(s): State<AppState>, AdminUser(a): AdminUser, Path(id): Path<String>) -> AppResult<Json<Value>> {
    let d = fetch_row(&s, &id).await?;
    let (token, prefix, hash) = new_token();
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
