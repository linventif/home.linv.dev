//! Compte de l'utilisateur connecté : profil, mot de passe, passkeys, sessions, jetons d'API.

use axum::{
    Json, Router,
    extract::{Path, State},
    http::StatusCode,
    routing::{delete, get, patch, post},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::FromRow;
use webauthn_rs::prelude::*;

use crate::{
    auth::{API_TOKEN_PREFIX, CurrentUser, SessionUser},
    error::{AppError, AppResult},
    routes::auth::hash_password,
    state::{AppState, Challenge},
    util::{b64url, log_activity, new_id, now, random_token, required, sha256_hex, valid_color},
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/", patch(update_profile))
        .route("/password", post(set_password))
        .route("/passkeys", get(list_passkeys))
        .route("/passkeys/start", post(passkey_register_start))
        .route("/passkeys/finish", post(passkey_register_finish))
        .route("/passkeys/{id}", delete(delete_passkey))
        .route("/sessions", get(list_sessions))
        .route("/sessions/others", delete(revoke_other_sessions))
        .route("/tokens", get(list_tokens).post(create_token))
        .route("/tokens/{id}", delete(delete_token))
        .route("/calendar-token", post(rotate_calendar_token))
        .route("/avatar", crate::routes::photos::avatar_route())
}

#[derive(Deserialize)]
struct ProfileUpdate {
    name: Option<String>,
    color: Option<String>,
    /// Verrou après N minutes d'inactivité ; 0 ou négatif pour le désactiver.
    lock_minutes: Option<i64>,
}

async fn update_profile(State(s): State<AppState>, user: CurrentUser, Json(b): Json<ProfileUpdate>) -> AppResult<StatusCode> {
    if let Some(name) = b.name {
        let name = required(&name, "nom", 60)?;
        sqlx::query("UPDATE users SET name = ? WHERE id = ?").bind(name).bind(&user.id).execute(&s.db).await?;
    }
    if let Some(color) = b.color {
        crate::ensure!(valid_color(&color), "Couleur invalide (#rrggbb)");
        sqlx::query("UPDATE users SET color = ? WHERE id = ?").bind(color).bind(&user.id).execute(&s.db).await?;
    }
    if let Some(m) = b.lock_minutes {
        let value = (m > 0).then_some(m.min(24 * 60));
        if value.is_some() {
            let (n,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM passkeys WHERE user_id = ?").bind(&user.id).fetch_one(&s.db).await?;
            crate::ensure!(n > 0, "Ajoute d'abord une passkey : c'est elle qui déverrouille l'appli");
        }
        sqlx::query("UPDATE users SET lock_minutes = ? WHERE id = ?").bind(value).bind(&user.id).execute(&s.db).await?;
    }
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
struct SetPassword {
    current: Option<String>,
    new: String,
}

async fn set_password(State(s): State<AppState>, user: CurrentUser, Json(b): Json<SetPassword>) -> AppResult<StatusCode> {
    let (existing,): (Option<String>,) =
        sqlx::query_as("SELECT password_hash FROM users WHERE id = ?").bind(&user.id).fetch_one(&s.db).await?;
    if let Some(hash) = existing {
        // Changer un mot de passe existant demande l'ancien.
        let ok = b.current.as_deref().is_some_and(|cur| {
            argon2::password_hash::phc::PasswordHash::new(&hash).is_ok_and(|h| {
                use argon2::password_hash::PasswordVerifier;
                argon2::Argon2::default().verify_password(cur.as_bytes(), &h).is_ok()
            })
        });
        if !ok {
            return Err(AppError::unauthorized("Mot de passe actuel incorrect"));
        }
    }
    let hash = hash_password(&b.new)?;
    sqlx::query("UPDATE users SET password_hash = ? WHERE id = ?").bind(hash).bind(&user.id).execute(&s.db).await?;
    // Déconnecte les autres appareils.
    sqlx::query("DELETE FROM sessions WHERE user_id = ? AND token_hash != ?")
        .bind(&user.id)
        .bind(user.session.as_deref().unwrap_or(""))
        .execute(&s.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

// --- Passkeys -------------------------------------------------------------------------------

#[derive(Serialize, FromRow)]
struct PasskeyInfo {
    id: String,
    name: String,
    created_at: chrono::DateTime<chrono::Utc>,
    last_used_at: Option<chrono::DateTime<chrono::Utc>>,
}

async fn list_passkeys(State(s): State<AppState>, user: CurrentUser) -> AppResult<Json<Vec<PasskeyInfo>>> {
    Ok(Json(
        sqlx::query_as("SELECT id, name, created_at, last_used_at FROM passkeys WHERE user_id = ? ORDER BY created_at")
            .bind(&user.id)
            .fetch_all(&s.db)
            .await?,
    ))
}

#[derive(Deserialize)]
struct RegisterStart {
    name: Option<String>,
}

async fn passkey_register_start(
    State(s): State<AppState>,
    SessionUser { user, status }: SessionUser,
    Json(b): Json<RegisterStart>,
) -> AppResult<Json<Value>> {
    // Ajouter une passkey depuis une appli verrouillée contournerait le verrou.
    if status.locked {
        return Err(AppError::new(StatusCode::LOCKED, "Appli verrouillée").with_code("locked"));
    }
    let existing: Vec<(String,)> =
        sqlx::query_as("SELECT passkey FROM passkeys WHERE user_id = ?").bind(&user.id).fetch_all(&s.db).await?;
    let exclude: Vec<CredentialID> = existing
        .iter()
        .filter_map(|(j,)| serde_json::from_str::<Passkey>(j).ok())
        .map(|p| p.cred_id().clone())
        .collect();
    let uuid = Uuid::parse_str(&user.id).map_err(AppError::internal)?;
    let (mut ccr, state) = s
        .webauthn
        .start_passkey_registration(uuid, &user.username, &user.name, Some(exclude))
        .map_err(AppError::internal)?;
    // On veut une passkey "découvrable" pour se connecter sans taper son e-mail.
    if let Some(sel) = ccr.public_key.authenticator_selection.as_mut() {
        sel.require_resident_key = true;
        sel.resident_key = Some(webauthn_rs_proto::ResidentKeyRequirement::Required);
    }
    let challenge_id = new_id();
    let name = b.name.map(|n| n.trim().chars().take(60).collect::<String>()).filter(|n| !n.is_empty());
    s.put_challenge(
        challenge_id.clone(),
        Challenge::Register { user_id: user.id.clone(), name: name.unwrap_or_else(|| "Passkey".into()), state },
    );
    Ok(Json(json!({ "challenge_id": challenge_id, "options": ccr.public_key })))
}

#[derive(Deserialize)]
struct RegisterFinish {
    challenge_id: String,
    credential: RegisterPublicKeyCredential,
}

async fn passkey_register_finish(
    State(s): State<AppState>,
    SessionUser { user, .. }: SessionUser,
    Json(b): Json<RegisterFinish>,
) -> AppResult<StatusCode> {
    let Some(Challenge::Register { user_id, name, state }) = s.take_challenge(&b.challenge_id) else {
        return Err(AppError::bad_request("Défi expiré, recommence"));
    };
    if user_id != user.id {
        return Err(AppError::forbidden("Défi d'un autre utilisateur"));
    }
    let passkey = s.webauthn.finish_passkey_registration(&b.credential, &state).map_err(|e| {
        tracing::info!("enregistrement passkey refusé: {e:?}");
        AppError::bad_request("Enregistrement de la passkey refusé")
    })?;
    let cred_id = b64url(passkey.cred_id().as_ref());
    sqlx::query(
        "INSERT INTO passkeys (id, user_id, name, credential_id, passkey, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(new_id())
    .bind(&user.id)
    .bind(&name)
    .bind(cred_id)
    .bind(serde_json::to_string(&passkey).map_err(AppError::internal)?)
    .bind(now())
    .execute(&s.db)
    .await
    .map_err(|e| match e {
        sqlx::Error::Database(d) if d.is_unique_violation() => AppError::conflict("Passkey déjà enregistrée"),
        e => e.into(),
    })?;
    log_activity(&s.db, Some(&user.id), "auth", &format!("a ajouté la passkey « {name} »"), None).await;
    Ok(StatusCode::CREATED)
}

async fn delete_passkey(State(s): State<AppState>, user: CurrentUser, Path(id): Path<String>) -> AppResult<StatusCode> {
    let r = sqlx::query("DELETE FROM passkeys WHERE id = ? AND user_id = ?").bind(id).bind(&user.id).execute(&s.db).await?;
    if r.rows_affected() == 0 {
        return Err(AppError::not_found("Passkey introuvable"));
    }
    // Plus de passkey : plus rien pour déverrouiller, on retire le verrou.
    sqlx::query("UPDATE users SET lock_minutes = NULL WHERE id = ? AND NOT EXISTS (SELECT 1 FROM passkeys WHERE user_id = ?)")
        .bind(&user.id)
        .bind(&user.id)
        .execute(&s.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

// --- Sessions ---------------------------------------------------------------------------------

#[derive(Serialize, FromRow)]
pub struct SessionInfo {
    #[serde(skip)]
    pub token_hash: String,
    pub id: String,
    pub method: String,
    pub user_agent: Option<String>,
    pub created_at: chrono::DateTime<chrono::Utc>,
    pub last_seen_at: chrono::DateTime<chrono::Utc>,
    #[sqlx(default)]
    pub current: bool,
}

async fn list_sessions(State(s): State<AppState>, user: CurrentUser) -> AppResult<Json<Vec<SessionInfo>>> {
    let mut rows: Vec<SessionInfo> = sqlx::query_as(
        "SELECT token_hash, substr(token_hash, 1, 12) AS id, method, user_agent, created_at, last_seen_at
         FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY last_seen_at DESC",
    )
    .bind(&user.id)
    .bind(now())
    .fetch_all(&s.db)
    .await?;
    for r in &mut rows {
        r.current = user.session.as_deref() == Some(r.token_hash.as_str());
    }
    Ok(Json(rows))
}

async fn revoke_other_sessions(State(s): State<AppState>, user: CurrentUser) -> AppResult<StatusCode> {
    sqlx::query("DELETE FROM sessions WHERE user_id = ? AND token_hash != ?")
        .bind(&user.id)
        .bind(user.session.as_deref().unwrap_or(""))
        .execute(&s.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

// --- Jetons d'API (domotique, scripts) -----------------------------------------------------

#[derive(Serialize, FromRow)]
struct TokenInfo {
    id: String,
    name: String,
    prefix: String,
    created_at: chrono::DateTime<chrono::Utc>,
    last_used_at: Option<chrono::DateTime<chrono::Utc>>,
}

async fn list_tokens(State(s): State<AppState>, user: CurrentUser) -> AppResult<Json<Vec<TokenInfo>>> {
    Ok(Json(
        sqlx::query_as(
            "SELECT id, name, prefix, created_at, last_used_at FROM api_tokens WHERE user_id = ? ORDER BY created_at DESC",
        )
        .bind(&user.id)
        .fetch_all(&s.db)
        .await?,
    ))
}

#[derive(Deserialize)]
struct NewToken {
    name: String,
}

async fn create_token(State(s): State<AppState>, user: CurrentUser, Json(b): Json<NewToken>) -> AppResult<Json<Value>> {
    let name = required(&b.name, "nom", 60)?;
    let token = format!("{API_TOKEN_PREFIX}{}", random_token());
    let id = new_id();
    sqlx::query("INSERT INTO api_tokens (id, user_id, name, prefix, token_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(&id)
        .bind(&user.id)
        .bind(&name)
        .bind(&token[..10])
        .bind(sha256_hex(&token))
        .bind(now())
        .execute(&s.db)
        .await?;
    // Le jeton en clair n'est renvoyé qu'une seule fois.
    Ok(Json(json!({ "id": id, "name": name, "token": token })))
}

async fn delete_token(State(s): State<AppState>, user: CurrentUser, Path(id): Path<String>) -> AppResult<StatusCode> {
    sqlx::query("DELETE FROM api_tokens WHERE id = ? AND user_id = ?").bind(id).bind(&user.id).execute(&s.db).await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn rotate_calendar_token(State(s): State<AppState>, user: CurrentUser) -> AppResult<Json<Value>> {
    let token = random_token();
    sqlx::query("UPDATE users SET calendar_token = ? WHERE id = ?").bind(&token).bind(&user.id).execute(&s.db).await?;
    Ok(Json(json!({ "calendar_token": token })))
}
