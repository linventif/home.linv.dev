//! Administration / debug (tableau de bord PC) : membres, sessions, requêtes récentes, e-mails,
//! réglages, sauvegarde de la base.

use axum::{
    Json, Router,
    body::Body,
    extract::{Path, Query, State},
    http::{StatusCode, header},
    response::{IntoResponse, Response},
    routing::{delete, get, patch, post},
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::FromRow;

use crate::{
    auth::{AdminUser, SureAdmin, revoke_access},
    error::{AppError, AppResult},
    routes::{auth::hash_password, calendar, dashboard, home},
    state::{AppState, RequestLogEntry},
    util::{log_activity, new_id, normalize_email, normalize_username, now, opt, required, valid_color},
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/overview", get(overview))
        .route("/users", get(list_users).post(create_user))
        .route("/users/{id}", patch(update_user).delete(delete_user))
        .route("/users/{id}/logout", post(logout_user))
        .route("/users/{id}/passkeys", delete(reset_passkeys))
        .route("/sessions", get(list_sessions))
        .route("/sessions/{id}", delete(revoke_session))
        .route("/requests", get(requests))
        .route("/outbox", get(outbox))
        .route("/activity", get(activity))
        .route("/settings", get(get_settings).put(put_settings))
        .route("/feeds/sync", post(sync_feeds))
        .route("/backup", get(backup))
        .merge(crate::backup::router())
}

async fn count(s: &AppState, sql: &'static str) -> i64 {
    sqlx::query_as::<_, (i64,)>(sql).fetch_one(&s.db).await.map(|r| r.0).unwrap_or(-1)
}

async fn overview(State(s): State<AppState>, _a: AdminUser) -> AppResult<Json<Value>> {
    let (page_count,): (i64,) = sqlx::query_as("PRAGMA page_count").fetch_one(&s.db).await?;
    let (page_size,): (i64,) = sqlx::query_as("PRAGMA page_size").fetch_one(&s.db).await?;
    let (sqlite_version,): (String,) = sqlx::query_as("SELECT sqlite_version()").fetch_one(&s.db).await?;
    let iot = home::iot_base(&s).await?;
    Ok(Json(json!({
        "version": env!("CARGO_PKG_VERSION"),
        "git_sha": option_env!("GIT_SHA").unwrap_or("dev"),
        "started_at": s.started_at,
        "uptime_seconds": (now() - s.started_at).num_seconds(),
        "public_url": s.config.public_url.as_str(),
        "rp_id": s.config.rp_id(),
        "timezone": s.config.timezone.name(),
        "smtp_configured": s.mailer.is_configured(),
        "email_login": s.config.email_login,
        "iot_api_url": iot.map(|u| u.to_string()),
        "database": {
            "size_bytes": page_count * page_size,
            "sqlite_version": sqlite_version,
        },
        "counts": {
            "users": count(&s, "SELECT COUNT(*) FROM users").await,
            "sessions": count(&s, "SELECT COUNT(*) FROM sessions").await,
            "passkeys": count(&s, "SELECT COUNT(*) FROM passkeys").await,
            "api_tokens": count(&s, "SELECT COUNT(*) FROM api_tokens").await,
            "cars": count(&s, "SELECT COUNT(*) FROM cars").await,
            "trips": count(&s, "SELECT COUNT(*) FROM car_trips").await,
            "events": count(&s, "SELECT COUNT(*) FROM events WHERE feed_id IS NULL").await,
            "imported_events": count(&s, "SELECT COUNT(*) FROM events WHERE feed_id IS NOT NULL").await,
            "feeds": count(&s, "SELECT COUNT(*) FROM calendar_feeds").await,
            "notes": count(&s, "SELECT COUNT(*) FROM notes").await,
            "issues_open": count(&s, "SELECT COUNT(*) FROM issues WHERE status != 'resolved'").await,
            "issues": count(&s, "SELECT COUNT(*) FROM issues").await,
            "devices": count(&s, "SELECT COUNT(*) FROM devices").await,
            "shopping": count(&s, "SELECT COUNT(*) FROM shopping_items WHERE cleared = 0 AND checked = 0").await,
            "clips": count(&s, "SELECT COUNT(*) FROM clips").await,
            "inventory": count(&s, "SELECT COUNT(*) FROM inventory_items").await,
        }
    })))
}

#[derive(Serialize, FromRow)]
struct AdminUserRow {
    id: String,
    username: String,
    #[serde(rename = "group")]
    member_group: String,
    relation: Option<String>,
    avatar_at: Option<DateTime<Utc>>,
    face: Option<String>,
    email: Option<String>,
    name: String,
    color: String,
    role: String,
    disabled: bool,
    has_password: bool,
    passkeys: i64,
    sessions: i64,
    created_at: DateTime<Utc>,
    last_login_at: Option<DateTime<Utc>>,
}

async fn list_users(State(s): State<AppState>, _a: AdminUser) -> AppResult<Json<Vec<AdminUserRow>>> {
    Ok(Json(
        sqlx::query_as(
            "SELECT u.id, u.username, u.member_group, u.relation, u.avatar_at, u.face, u.email, u.name, u.color, u.role, u.disabled, u.password_hash IS NOT NULL AS has_password,
               (SELECT COUNT(*) FROM passkeys p WHERE p.user_id = u.id) AS passkeys,
               (SELECT COUNT(*) FROM sessions x WHERE x.user_id = u.id AND x.expires_at > ?) AS sessions,
               u.created_at, u.last_login_at
             FROM users u ORDER BY u.name",
        )
        .bind(now())
        .fetch_all(&s.db)
        .await?,
    ))
}

#[derive(Deserialize)]
struct UserInput {
    username: Option<String>,
    /// `family` ou `extended`.
    group: Option<String>,
    /// Lien de parenté libre (père, fille, petit ami…) ; `""` pour l'effacer.
    relation: Option<String>,
    /// Facultatif ; `""` pour le retirer.
    email: Option<String>,
    name: Option<String>,
    color: Option<String>,
    /// To give a face to someone who hasn't picked one yet; they can change it.
    face: Option<String>,
    role: Option<String>,
    disabled: Option<bool>,
    /// Mot de passe initial (facultatif : le membre peut se connecter par code e-mail).
    password: Option<String>,
}

pub struct NewUser<'a> {
    pub username: &'a str,
    pub email: Option<&'a str>,
    pub name: &'a str,
    pub color: &'a str,
    pub role: &'a str,
    pub password: Option<&'a str>,
}

pub async fn insert_user(s: &AppState, u: NewUser<'_>) -> AppResult<String> {
    let (email, name, color, role, password) = (u.email, u.name, u.color, u.role, u.password);
    let hash = password.filter(|p| !p.is_empty()).map(hash_password).transpose()?;
    let id = new_id();
    sqlx::query(
        "INSERT INTO users (id, username, email, name, color, role, password_hash, calendar_token, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(u.username)
    .bind(email)
    .bind(name)
    .bind(color)
    .bind(role)
    .bind(hash)
    .bind(s.new_token())
    .bind(now())
    .execute(&s.db)
    .await
    .map_err(|e| match e {
        sqlx::Error::Database(d) if d.is_unique_violation() => AppError::conflict("Cet identifiant ou cet e-mail est déjà utilisé"),
        e => e.into(),
    })?;
    Ok(id)
}

pub async fn next_color(s: &AppState) -> &'static str {
    let n = count(s, "SELECT COUNT(*) FROM users").await.max(0) as usize;
    PALETTE[n % PALETTE.len()]
}

const PALETTE: &[&str] = &["#6366f1", "#ec4899", "#14b8a6", "#f59e0b", "#8b5cf6", "#ef4444", "#22c55e", "#0ea5e9"];

async fn create_user(State(s): State<AppState>, AdminUser(a): AdminUser, Json(b): Json<UserInput>) -> AppResult<Json<Value>> {
    let username = normalize_username(b.username.as_deref().unwrap_or(""))?;
    let email = opt(b.email).map(|e| normalize_email(&e)).transpose()?;
    let name = required(b.name.as_deref().unwrap_or(""), "nom", 60)?;
    let password = opt(b.password);
    // Sans connexion par e-mail, un membre sans mot de passe ne pourrait jamais se connecter.
    crate::ensure!(
        password.is_some() || (s.config.email_login && email.is_some()),
        "Mot de passe initial requis (la connexion par e-mail est désactivée)"
    );
    let role = b.role.unwrap_or_else(|| "member".into());
    crate::ensure!(role == "admin" || role == "member", "Rôle inconnu");
    let color = match b.color {
        Some(color) => color,
        None => next_color(&s).await.into(),
    };
    crate::ensure!(valid_color(&color), "Couleur invalide");
    let group = b.group.unwrap_or_else(|| "family".into());
    crate::ensure!(group == "family" || group == "extended", "Groupe inconnu");
    let id = insert_user(
        &s,
        NewUser { username: &username, email: email.as_deref(), name: &name, color: &color, role: &role, password: password.as_deref() },
    )
    .await?;
    sqlx::query("UPDATE users SET member_group = ?, relation = ? WHERE id = ?")
        .bind(&group)
        .bind(opt(b.relation).map(|r| r.chars().take(40).collect::<String>()))
        .bind(&id)
        .execute(&s.db)
        .await?;
    if let Some(face) = b.face {
        super::account::set_face(&s, &id, face).await?;
    }
    log_activity(&s.db, Some(&a.id), "member", &format!("a ajouté {name} à la maison"), Some(&id)).await;
    Ok(Json(json!({ "id": id })))
}

async fn update_user(
    State(s): State<AppState>,
    AdminUser(a): AdminUser,
    Path(id): Path<String>,
    Json(b): Json<UserInput>,
) -> AppResult<StatusCode> {
    let exists: Option<(String,)> = sqlx::query_as("SELECT id FROM users WHERE id = ?").bind(&id).fetch_optional(&s.db).await?;
    exists.ok_or_else(|| AppError::not_found("Membre introuvable"))?;
    if let Some(face) = b.face {
        super::account::set_face(&s, &id, face).await?;
    }
    if id == a.id {
        crate::ensure!(b.role.as_deref().is_none_or(|r| r == "admin"), "Tu ne peux pas retirer ton propre rôle admin");
        crate::ensure!(b.disabled != Some(true), "Tu ne peux pas désactiver ton propre compte");
    }
    let unique = |e: sqlx::Error| match e {
        sqlx::Error::Database(d) if d.is_unique_violation() => AppError::conflict("Cet identifiant ou cet e-mail est déjà utilisé"),
        e => e.into(),
    };
    if let Some(username) = b.username {
        let username = normalize_username(&username)?;
        sqlx::query("UPDATE users SET username = ? WHERE id = ?").bind(username).bind(&id).execute(&s.db).await.map_err(unique)?;
    }
    if let Some(email) = b.email {
        let email = opt(Some(email)).map(|e| normalize_email(&e)).transpose()?;
        sqlx::query("UPDATE users SET email = ? WHERE id = ?").bind(email).bind(&id).execute(&s.db).await.map_err(unique)?;
    }
    if let Some(name) = b.name {
        sqlx::query("UPDATE users SET name = ? WHERE id = ?").bind(required(&name, "nom", 60)?).bind(&id).execute(&s.db).await?;
    }
    if let Some(color) = b.color {
        crate::ensure!(valid_color(&color), "Couleur invalide");
        sqlx::query("UPDATE users SET color = ? WHERE id = ?").bind(color).bind(&id).execute(&s.db).await?;
    }
    if let Some(group) = b.group {
        crate::ensure!(group == "family" || group == "extended", "Groupe inconnu");
        crate::ensure!(!(id == a.id && group == "extended"), "Tu ne peux pas te placer toi-même dans l'entourage");
        sqlx::query("UPDATE users SET member_group = ? WHERE id = ?").bind(group).bind(&id).execute(&s.db).await?;
    }
    if let Some(rel) = b.relation {
        let rel = opt(Some(rel)).map(|r| r.chars().take(40).collect::<String>());
        sqlx::query("UPDATE users SET relation = ? WHERE id = ?").bind(rel).bind(&id).execute(&s.db).await?;
    }
    if let Some(role) = b.role {
        crate::ensure!(role == "admin" || role == "member", "Rôle inconnu");
        sqlx::query("UPDATE users SET role = ? WHERE id = ?").bind(role).bind(&id).execute(&s.db).await?;
    }
    if let Some(disabled) = b.disabled {
        sqlx::query("UPDATE users SET disabled = ? WHERE id = ?").bind(disabled).bind(&id).execute(&s.db).await?;
        if disabled {
            revoke_access(&s, &id, None).await?;
        }
    }
    if let Some(pw) = b.password {
        // Chaîne vide : supprime le mot de passe (connexion par e-mail / passkey uniquement).
        let hash = if pw.is_empty() { None } else { Some(hash_password(&pw)?) };
        sqlx::query("UPDATE users SET password_hash = ? WHERE id = ?").bind(hash).bind(&id).execute(&s.db).await?;
        // The admin's own current session stays open.
        revoke_access(&s, &id, a.session.as_deref()).await?;
    }
    Ok(StatusCode::NO_CONTENT)
}

async fn delete_user(State(s): State<AppState>, AdminUser(a): AdminUser, Path(id): Path<String>) -> AppResult<StatusCode> {
    crate::ensure!(id != a.id, "Tu ne peux pas supprimer ton propre compte");
    let r = sqlx::query("DELETE FROM users WHERE id = ?").bind(&id).execute(&s.db).await?;
    if r.rows_affected() == 0 {
        return Err(AppError::not_found("Membre introuvable"));
    }
    log_activity(&s.db, Some(&a.id), "admin", "a supprimé un membre", None).await;
    Ok(StatusCode::NO_CONTENT)
}

/// Téléphone perdu/changé : supprime les passkeys du membre (et ses sessions) ; il se reconnecte avec
/// un mot de passe (à redéfinir si besoin) puis crée une nouvelle passkey.
async fn reset_passkeys(State(s): State<AppState>, AdminUser(a): AdminUser, Path(id): Path<String>) -> AppResult<StatusCode> {
    let r = sqlx::query("DELETE FROM passkeys WHERE user_id = ?").bind(&id).execute(&s.db).await?;
    sqlx::query("UPDATE users SET lock_minutes = NULL WHERE id = ?").bind(&id).execute(&s.db).await?;
    revoke_access(&s, &id, a.session.as_deref()).await?;
    log_activity(&s.db, Some(&a.id), "admin", &format!("a supprimé {} empreinte(s) d'un membre", r.rows_affected()), Some(&id)).await;
    Ok(StatusCode::NO_CONTENT)
}

async fn logout_user(State(s): State<AppState>, _a: AdminUser, Path(id): Path<String>) -> AppResult<StatusCode> {
    revoke_access(&s, &id, None).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Serialize, FromRow)]
struct SessionRow {
    id: String,
    user_name: String,
    method: String,
    user_agent: Option<String>,
    created_at: DateTime<Utc>,
    last_seen_at: DateTime<Utc>,
    expires_at: DateTime<Utc>,
}

async fn list_sessions(State(s): State<AppState>, _a: AdminUser) -> AppResult<Json<Vec<SessionRow>>> {
    Ok(Json(
        sqlx::query_as(
            "SELECT substr(s.token_hash, 1, 12) AS id, u.name AS user_name, s.method, s.user_agent, s.created_at,
               s.last_seen_at, s.expires_at
             FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.expires_at > ? ORDER BY s.last_seen_at DESC",
        )
        .bind(now())
        .fetch_all(&s.db)
        .await?,
    ))
}

async fn revoke_session(State(s): State<AppState>, _a: AdminUser, Path(id): Path<String>) -> AppResult<StatusCode> {
    crate::ensure!(id.len() == 12 && id.chars().all(|c| c.is_ascii_hexdigit()), "Identifiant invalide");
    sqlx::query("DELETE FROM sessions WHERE substr(token_hash, 1, 12) = ?").bind(id).execute(&s.db).await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn requests(State(s): State<AppState>, _a: AdminUser) -> Json<Vec<RequestLogEntry>> {
    Json(s.requests.lock().unwrap().iter().rev().cloned().collect())
}

async fn outbox(State(s): State<AppState>, _a: AdminUser) -> Json<Value> {
    let mails: Vec<_> = s.mailer.outbox.lock().unwrap().iter().rev().cloned().collect();
    Json(json!({ "smtp_configured": s.mailer.is_configured(), "mails": mails }))
}

#[derive(Deserialize)]
struct LimitQuery {
    limit: Option<i64>,
}

async fn activity(State(s): State<AppState>, _a: AdminUser, Query(q): Query<LimitQuery>) -> AppResult<Json<Vec<dashboard::ActivityEntry>>> {
    Ok(Json(dashboard::fetch_activity(&s, q.limit.unwrap_or(200), true).await?))
}

async fn get_settings(State(s): State<AppState>, _a: AdminUser) -> AppResult<Json<Value>> {
    let rows: Vec<(String, String)> = sqlx::query_as("SELECT key, value FROM settings").fetch_all(&s.db).await?;
    let mut map = serde_json::Map::new();
    for (k, v) in rows {
        map.insert(k, Value::String(v));
    }
    Ok(Json(json!({
        "settings": map,
        "extended_features": crate::perms::extended_features(&s).await?,
        "features": crate::perms::FEATURES,
        "disabled_features": crate::perms::disabled_features(&s).await?,
        "house": crate::perms::house(&s).await?,
        "env": { "iot_api_url": s.config.iot_api_url.as_ref().map(|u| u.to_string()) }
    })))
}

#[derive(Deserialize)]
struct SettingsInput {
    iot_api_url: Option<String>,
    require_passkey: Option<bool>,
    /// Sections ouvertes au groupe étendu.
    extended_features: Option<Vec<String>>,
    /// Sections switched off for everyone.
    disabled_features: Option<Vec<String>>,
    /// Rooms of the house, most important first.
    room_order: Option<Vec<String>>,
    roof: Option<String>,
    home_style: Option<String>,
    /// The first setup is done.
    house_ready: Option<bool>,
    /// Icon of the app, empty to follow the seasons.
    app_icon: Option<String>,
}

pub async fn save_setting(s: &AppState, key: &str, value: impl serde::Serialize) -> AppResult<()> {
    let value = match serde_json::to_value(value).map_err(AppError::internal)? {
        Value::String(text) => text,
        other => other.to_string(),
    };
    sqlx::query("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
        .bind(key).bind(value).execute(&s.db).await?;
    Ok(())
}

async fn put_settings(State(s): State<AppState>, AdminUser(a): AdminUser, Json(b): Json<SettingsInput>) -> AppResult<StatusCode> {
    if let Some(list) = b.extended_features {
        let clean: Vec<&str> = crate::perms::FEATURES.iter().copied().filter(|f| list.iter().any(|x| x == f)).collect();
        sqlx::query("INSERT INTO settings (key, value) VALUES ('extended_features', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
            .bind(serde_json::to_string(&clean).map_err(AppError::internal)?)
            .execute(&s.db)
            .await?;
    }
    if let Some(list) = b.disabled_features {
        let clean: Vec<&str> = crate::perms::FEATURES.iter().copied().filter(|f| list.iter().any(|x| x == f)).collect();
        save_setting(&s, "disabled_features", clean).await?;
    }
    if let Some(order) = b.room_order {
        save_setting(&s, "room_order", crate::perms::ordered_rooms(&order)).await?;
    }
    if let Some(roof) = b.roof {
        crate::ensure!(crate::perms::ROOFS.contains(&roof.as_str()), "Toit inconnu");
        save_setting(&s, "roof", roof).await?;
    }
    if let Some(style) = b.home_style {
        crate::ensure!(crate::perms::valid_slug(&style), "Style inconnu");
        save_setting(&s, "home_style", style).await?;
    }
    if let Some(icon) = b.app_icon {
        crate::ensure!(icon.is_empty() || crate::perms::valid_slug(&icon), "Icône inconnue");
        save_setting(&s, "app_icon", icon).await?;
    }
    if b.house_ready == Some(true) {
        save_setting(&s, "house_ready", true).await?;
    }
    if let Some(on) = b.require_passkey {
        if on {
            // Ne pas s'enfermer dehors : l'admin qui active la règle doit déjà avoir une passkey.
            let (n,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM passkeys WHERE user_id = ?").bind(&a.id).fetch_one(&s.db).await?;
            crate::ensure!(n > 0, "Active d'abord l'empreinte sur ton propre compte");
        }
        sqlx::query("INSERT INTO settings (key, value) VALUES ('require_passkey', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
            .bind(if on { "true" } else { "false" })
            .execute(&s.db)
            .await?;
        log_activity(&s.db, Some(&a.id), "admin", if on { "a rendu l'empreinte obligatoire" } else { "a rendu l'empreinte facultative" }, None).await;
    }
    if let Some(u) = b.iot_api_url {
        let u = u.trim().to_string();
        if !u.is_empty() {
            let parsed: url::Url = u.parse().map_err(|_| AppError::bad_request("URL invalide"))?;
            crate::ensure!(matches!(parsed.scheme(), "http" | "https"), "URL http(s) attendue");
        }
        sqlx::query("INSERT INTO settings (key, value) VALUES ('iot_api_url', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
            .bind(u)
            .execute(&s.db)
            .await?;
    }
    Ok(StatusCode::NO_CONTENT)
}

async fn sync_feeds(State(s): State<AppState>, _a: AdminUser) -> StatusCode {
    let s2 = s.clone();
    tokio::spawn(async move { calendar::sync_all_feeds(&s2).await });
    StatusCode::ACCEPTED
}

/// Copie cohérente de la base (VACUUM INTO), téléchargée telle quelle : toute la maison dans un fichier, d'où
/// l'empreinte.
async fn backup(State(s): State<AppState>, SureAdmin(a): SureAdmin) -> AppResult<Response> {
    log_activity(&s.db, Some(&a.id), "admin", "a téléchargé une copie de la base", None).await;
    let path = std::env::temp_dir().join(format!("home-backup-{}.db", new_id()));
    let path_str = path.to_string_lossy().to_string();
    sqlx::query("VACUUM INTO ?").bind(&path_str).execute(&s.db).await?;
    let bytes = tokio::fs::read(&path).await.map_err(AppError::internal);
    let _ = tokio::fs::remove_file(&path).await;
    let name = format!("home-{}.db", now().format("%Y%m%d-%H%M"));
    Ok((
        [
            (header::CONTENT_TYPE, "application/vnd.sqlite3".to_string()),
            (header::CONTENT_DISPOSITION, format!("attachment; filename=\"{name}\"")),
        ],
        Body::from(bytes?),
    )
        .into_response())
}
