//! Connexion : mot de passe, code à usage unique par e-mail, passkey (WebAuthn).

use argon2::{
    Argon2,
    password_hash::{PasswordHasher, PasswordVerifier, phc::PasswordHash},
};
use axum::{
    Json, Router,
    extract::State,
    http::{HeaderMap, StatusCode, header::USER_AGENT},
    routing::{get, post},
};
use axum_extra::extract::cookie::CookieJar;
use chrono::Duration;
use rand::Rng;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use webauthn_rs::prelude::*;

use crate::{
    auth::{CurrentUser, SessionStatus, SessionUser, clear_session_cookie, create_session, require_passkey_policy},
    error::{AppError, AppResult},
    state::{AppState, Challenge},
    util::{b64url, log_activity, new_id, normalize_email, now, sha256_hex},
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/config", get(config))
        .route("/me", get(me))
        .route("/logout", post(logout))
        .route("/password", post(login_password))
        .route("/email/request", post(email_request))
        .route("/email/verify", post(email_verify))
        .route("/passkey/start", post(passkey_start))
        .route("/passkey/finish", post(passkey_finish))
        .route("/verify/start", post(verify_start))
        .route("/verify/finish", post(verify_finish))
        .route("/verify/password", post(verify_password))
}

fn user_agent(h: &HeaderMap) -> Option<String> {
    h.get(USER_AGENT).and_then(|v| v.to_str().ok()).map(str::to_string)
}

pub fn hash_password(password: &str) -> AppResult<String> {
    if password.chars().count() < 8 {
        return Err(AppError::bad_request("Le mot de passe doit faire au moins 8 caractères"));
    }
    if password.len() > 512 {
        return Err(AppError::bad_request("Mot de passe trop long"));
    }
    Argon2::default()
        .hash_password(password.as_bytes())
        .map(|h| h.to_string())
        .map_err(AppError::internal)
}

pub fn verify_password_hash(password: &str, hash: &str) -> bool {
    PasswordHash::new(hash)
        .map(|h| Argon2::default().verify_password(password.as_bytes(), &h).is_ok())
        .unwrap_or(false)
}

#[derive(Serialize)]
struct AuthConfig {
    app_name: String,
    email_login: bool,
    email_delivery: bool,
}

async fn config(State(s): State<AppState>) -> Json<AuthConfig> {
    Json(AuthConfig {
        app_name: s.config.app_name.clone(),
        email_login: s.config.email_login,
        email_delivery: s.mailer.is_configured(),
    })
}

#[derive(Serialize)]
pub struct Me {
    #[serde(flatten)]
    user: CurrentUser,
    #[serde(flatten)]
    status: SessionStatus,
    require_passkey: bool,
    relation: Option<String>,
    avatar_at: Option<chrono::DateTime<chrono::Utc>>,
    /// Sections accessibles (toutes pour la famille).
    features: Vec<String>,
    has_password: bool,
    passkeys: i64,
    calendar_token: String,
}

pub async fn me(State(s): State<AppState>, SessionUser { user, status }: SessionUser) -> AppResult<Json<Me>> {
    let (has_password, calendar_token): (bool, String) =
        sqlx::query_as("SELECT password_hash IS NOT NULL, calendar_token FROM users WHERE id = ?")
            .bind(&user.id)
            .fetch_one(&s.db)
            .await?;
    let (passkeys,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM passkeys WHERE user_id = ?")
        .bind(&user.id)
        .fetch_one(&s.db)
        .await?;
    let require_passkey = require_passkey_policy(&s).await?;
    let (relation, avatar_at): (Option<String>, Option<chrono::DateTime<chrono::Utc>>) =
        sqlx::query_as("SELECT relation, avatar_at FROM users WHERE id = ?").bind(&user.id).fetch_one(&s.db).await?;
    let features = crate::perms::features_for(&s, &user.group).await?;
    Ok(Json(Me { user, status, require_passkey, relation, avatar_at, features, has_password, passkeys, calendar_token }))
}

async fn logout(State(s): State<AppState>, jar: CookieJar, SessionUser { user, .. }: SessionUser) -> AppResult<(CookieJar, StatusCode)> {
    if let Some(hash) = &user.session {
        sqlx::query("DELETE FROM sessions WHERE token_hash = ?").bind(hash).execute(&s.db).await?;
    }
    Ok((clear_session_cookie(jar), StatusCode::NO_CONTENT))
}

/// Utilisateur actif par e-mail : (id, password_hash).
async fn find_active_user(s: &AppState, email: &str) -> AppResult<Option<(String, Option<String>)>> {
    Ok(sqlx::query_as("SELECT id, password_hash FROM users WHERE email = ? AND disabled = 0")
        .bind(email)
        .fetch_optional(&s.db)
        .await?)
}

// --- Mot de passe ---------------------------------------------------------------------------

#[derive(Deserialize)]
struct PasswordLogin {
    /// Identifiant ou adresse e-mail.
    #[serde(alias = "email")]
    login: String,
    password: String,
}

async fn login_password(
    State(s): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(body): Json<PasswordLogin>,
) -> AppResult<(CookieJar, Json<Value>)> {
    let login = body.login.trim().to_lowercase();
    if login.is_empty() {
        return Err(AppError::bad_request("Identifiant requis"));
    }
    if s.is_locked(&login) {
        return Err(AppError::too_many("Trop de tentatives, réessaie dans 15 minutes"));
    }
    let user: Option<(String, Option<String>)> =
        sqlx::query_as("SELECT id, password_hash FROM users WHERE (username = ?1 OR email = ?1) AND disabled = 0")
            .bind(&login)
            .fetch_optional(&s.db)
            .await?;
    let ok = match &user {
        Some((_, Some(hash))) => verify_password_hash(&body.password, hash),
        _ => {
            // Même coût qu'une vérification réelle, pour ne pas révéler l'existence du compte.
            let _ = hash_password("timing-equalizer-password");
            false
        }
    };
    if !ok {
        s.record_failure(&login);
        return Err(AppError::unauthorized("Identifiant ou mot de passe incorrect"));
    }
    s.clear_failures(&login);
    let (id, _) = user.unwrap();
    // Passkey obligatoire : une fois la passkey créée, le mot de passe ne suffit plus.
    if require_passkey_policy(&s).await? {
        let (n,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM passkeys WHERE user_id = ?").bind(&id).fetch_one(&s.db).await?;
        if n > 0 {
            return Err(AppError::forbidden("Connexion par passkey obligatoire : utilise ton empreinte").with_code("passkey_only"));
        }
    }
    let jar = create_session(&s, jar, &id, "password", user_agent(&headers)).await?;
    Ok((jar, Json(json!({ "ok": true }))))
}

// --- Code par e-mail ------------------------------------------------------------------------

#[derive(Deserialize)]
struct EmailRequest {
    email: String,
}

const CODE_TTL_MIN: i64 = 10;

async fn email_request(State(s): State<AppState>, Json(body): Json<EmailRequest>) -> AppResult<Json<Value>> {
    if !s.config.email_login {
        return Err(AppError::not_found("Connexion par e-mail désactivée"));
    }
    let email = normalize_email(&body.email)?;
    // Réponse identique que le compte existe ou non.
    let generic = Json(json!({ "ok": true, "ttl_minutes": CODE_TTL_MIN }));
    if find_active_user(&s, &email).await?.is_none() {
        tracing::info!(%email, "code demandé pour un e-mail inconnu");
        return Ok(generic);
    }

    let recent: Option<(chrono::DateTime<chrono::Utc>,)> =
        sqlx::query_as("SELECT created_at FROM email_codes WHERE email = ?").bind(&email).fetch_optional(&s.db).await?;
    if recent.is_some_and(|(t,)| now() - t < Duration::seconds(45)) {
        return Err(AppError::too_many("Un code vient d'être envoyé, patiente un peu avant d'en redemander un"));
    }

    let code = format!("{:06}", rand::thread_rng().gen_range(0..1_000_000));
    sqlx::query(
        "INSERT INTO email_codes (email, code_hash, attempts, created_at, expires_at) VALUES (?, ?, 0, ?, ?)
         ON CONFLICT(email) DO UPDATE SET code_hash = excluded.code_hash, attempts = 0,
           created_at = excluded.created_at, expires_at = excluded.expires_at",
    )
    .bind(&email)
    .bind(sha256_hex(&format!("{email}:{code}")))
    .bind(now())
    .bind(now() + Duration::minutes(CODE_TTL_MIN))
    .execute(&s.db)
    .await?;

    let body = format!(
        "Bonjour,\n\nTon code de connexion à {app} : {code}\n\nIl est valable {CODE_TTL_MIN} minutes. \
         Si tu n'as rien demandé, ignore ce message.\n\n{url}\n",
        app = s.config.app_name,
        url = s.config.public_url,
    );
    s.mailer
        .send(&email, &format!("{code} — ton code {}", s.config.app_name), body)
        .await
        .map_err(|e| {
            tracing::error!("envoi du code impossible: {e:#}");
            AppError::new(StatusCode::BAD_GATEWAY, "Impossible d'envoyer l'e-mail")
        })?;
    Ok(generic)
}

#[derive(Deserialize)]
struct EmailVerify {
    email: String,
    code: String,
}

async fn email_verify(
    State(s): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(body): Json<EmailVerify>,
) -> AppResult<(CookieJar, Json<Value>)> {
    if !s.config.email_login {
        return Err(AppError::not_found("Connexion par e-mail désactivée"));
    }
    let email = normalize_email(&body.email)?;
    let code: String = body.code.chars().filter(|c| c.is_ascii_digit()).collect();
    let row: Option<(String, i64, chrono::DateTime<chrono::Utc>)> =
        sqlx::query_as("SELECT code_hash, attempts, expires_at FROM email_codes WHERE email = ?")
            .bind(&email)
            .fetch_optional(&s.db)
            .await?;
    let invalid = || AppError::unauthorized("Code invalide ou expiré");
    let (hash, attempts, expires) = row.ok_or_else(invalid)?;
    if expires < now() || attempts >= 5 {
        sqlx::query("DELETE FROM email_codes WHERE email = ?").bind(&email).execute(&s.db).await?;
        return Err(invalid());
    }
    if sha256_hex(&format!("{email}:{code}")) != hash {
        sqlx::query("UPDATE email_codes SET attempts = attempts + 1 WHERE email = ?").bind(&email).execute(&s.db).await?;
        return Err(invalid());
    }
    sqlx::query("DELETE FROM email_codes WHERE email = ?").bind(&email).execute(&s.db).await?;
    let (id, _) = find_active_user(&s, &email).await?.ok_or_else(invalid)?;
    let jar = create_session(&s, jar, &id, "email", user_agent(&headers)).await?;
    Ok((jar, Json(json!({ "ok": true }))))
}

// --- Passkey (identifiants découvrables : pas besoin de taper son e-mail) --------------------

async fn passkey_start(State(s): State<AppState>) -> AppResult<Json<Value>> {
    let (rcr, state) = s.webauthn.start_discoverable_authentication().map_err(AppError::internal)?;
    let challenge_id = new_id();
    s.put_challenge(challenge_id.clone(), Challenge::Login(state));
    Ok(Json(json!({ "challenge_id": challenge_id, "options": rcr.public_key })))
}

#[derive(Deserialize)]
struct PasskeyFinish {
    challenge_id: String,
    credential: PublicKeyCredential,
}

async fn passkey_finish(
    State(s): State<AppState>,
    jar: CookieJar,
    headers: HeaderMap,
    Json(body): Json<PasskeyFinish>,
) -> AppResult<(CookieJar, Json<Value>)> {
    let Some(Challenge::Login(state)) = s.take_challenge(&body.challenge_id) else {
        return Err(AppError::bad_request("Défi expiré, recommence"));
    };
    let (user_uuid, cred_id) = s
        .webauthn
        .identify_discoverable_authentication(&body.credential)
        .map_err(|_| AppError::unauthorized("Passkey non reconnue"))?;
    let cred_id = b64url(cred_id);

    let row: Option<(String, String, String)> = sqlx::query_as(
        "SELECT p.id, p.passkey, u.id FROM passkeys p JOIN users u ON u.id = p.user_id
         WHERE p.credential_id = ? AND u.disabled = 0",
    )
    .bind(&cred_id)
    .fetch_optional(&s.db)
    .await?;
    let (pk_id, pk_json, user_id) = row.ok_or_else(|| AppError::unauthorized("Passkey non reconnue"))?;
    if user_id != user_uuid.to_string() {
        return Err(AppError::unauthorized("Passkey non reconnue"));
    }
    let mut passkey: Passkey = serde_json::from_str(&pk_json).map_err(AppError::internal)?;
    let result = s
        .webauthn
        .finish_discoverable_authentication_v2(&body.credential, state, &passkey)
        .map_err(|e| {
            tracing::info!("échec passkey: {e:?}");
            AppError::unauthorized("Vérification de la passkey échouée")
        })?;
    passkey.update_credential(&result);
    sqlx::query("UPDATE passkeys SET passkey = ?, last_used_at = ? WHERE id = ?")
        .bind(serde_json::to_string(&passkey).map_err(AppError::internal)?)
        .bind(now())
        .bind(&pk_id)
        .execute(&s.db)
        .await?;
    let jar = create_session(&s, jar, &user_id, "passkey", user_agent(&headers)).await?;
    log_activity(&s.db, Some(&user_id), "auth", "s'est connecté avec une passkey", None).await;
    Ok((jar, Json(json!({ "ok": true }))))
}

// --- Vérification forte (déverrouillage de l'appli, affichage des secrets du coffre) ----------

async fn mark_verified(s: &AppState, session: Option<&str>) -> AppResult<()> {
    if let Some(hash) = session {
        sqlx::query("UPDATE sessions SET verified_at = ?, active_at = ? WHERE token_hash = ?")
            .bind(now())
            .bind(now())
            .bind(hash)
            .execute(&s.db)
            .await?;
    }
    Ok(())
}

/// Défi limité aux passkeys de l'utilisateur connecté.
async fn verify_start(State(s): State<AppState>, SessionUser { user, .. }: SessionUser) -> AppResult<Json<Value>> {
    crate::ensure!(user.session.is_some(), "Réservé aux sessions de l'appli");
    let rows: Vec<(String,)> = sqlx::query_as("SELECT passkey FROM passkeys WHERE user_id = ?").bind(&user.id).fetch_all(&s.db).await?;
    let keys: Vec<Passkey> = rows.iter().filter_map(|(j,)| serde_json::from_str(j).ok()).collect();
    if keys.is_empty() {
        return Err(AppError::bad_request("Aucune passkey sur ce compte").with_code("no_passkey"));
    }
    let (rcr, state) = s.webauthn.start_passkey_authentication(&keys).map_err(AppError::internal)?;
    let challenge_id = new_id();
    s.put_challenge(challenge_id.clone(), Challenge::Verify { user_id: user.id, state });
    Ok(Json(json!({ "challenge_id": challenge_id, "options": rcr.public_key })))
}

async fn verify_finish(
    State(s): State<AppState>,
    SessionUser { user, .. }: SessionUser,
    Json(body): Json<PasskeyFinish>,
) -> AppResult<StatusCode> {
    let Some(Challenge::Verify { user_id, state }) = s.take_challenge(&body.challenge_id) else {
        return Err(AppError::bad_request("Défi expiré, recommence"));
    };
    if user_id != user.id {
        return Err(AppError::forbidden("Défi d'un autre utilisateur"));
    }
    let result = s.webauthn.finish_passkey_authentication(&body.credential, &state).map_err(|e| {
        tracing::info!("vérification passkey refusée: {e:?}");
        AppError::unauthorized("Vérification refusée")
    })?;
    // Mise à jour du compteur de la passkey utilisée.
    let cred_id = b64url(result.cred_id().as_ref());
    let row: Option<(String, String)> = sqlx::query_as("SELECT id, passkey FROM passkeys WHERE credential_id = ? AND user_id = ?")
        .bind(&cred_id)
        .bind(&user.id)
        .fetch_optional(&s.db)
        .await?;
    if let Some((pk_id, json)) = row {
        if let Ok(mut pk) = serde_json::from_str::<Passkey>(&json) {
            pk.update_credential(&result);
            sqlx::query("UPDATE passkeys SET passkey = ?, last_used_at = ? WHERE id = ?")
                .bind(serde_json::to_string(&pk).map_err(AppError::internal)?)
                .bind(now())
                .bind(pk_id)
                .execute(&s.db)
                .await?;
        }
    }
    mark_verified(&s, user.session.as_deref()).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
struct VerifyPassword {
    password: String,
}

/// Vérification par mot de passe : seulement pour un compte qui n'a pas encore de passkey.
async fn verify_password(
    State(s): State<AppState>,
    SessionUser { user, status }: SessionUser,
    Json(body): Json<VerifyPassword>,
) -> AppResult<StatusCode> {
    if status.passkeys > 0 {
        return Err(AppError::forbidden("Utilise ta passkey (empreinte) pour confirmer").with_code("passkey_only"));
    }
    let key = format!("verify:{}", user.id);
    if s.is_locked(&key) {
        return Err(AppError::too_many("Trop de tentatives, réessaie dans 15 minutes"));
    }
    let (hash,): (Option<String>,) = sqlx::query_as("SELECT password_hash FROM users WHERE id = ?").bind(&user.id).fetch_one(&s.db).await?;
    if !hash.as_deref().is_some_and(|h| verify_password_hash(&body.password, h)) {
        s.record_failure(&key);
        return Err(AppError::unauthorized("Mot de passe incorrect"));
    }
    s.clear_failures(&key);
    mark_verified(&s, user.session.as_deref()).await?;
    Ok(StatusCode::NO_CONTENT)
}
