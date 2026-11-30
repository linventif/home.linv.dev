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
    auth::{CurrentUser, clear_session_cookie, create_session},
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

fn verify_password(password: &str, hash: &str) -> bool {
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
    has_password: bool,
    passkeys: i64,
    calendar_token: String,
}

pub async fn me(State(s): State<AppState>, user: CurrentUser) -> AppResult<Json<Me>> {
    let (has_password, calendar_token): (bool, String) =
        sqlx::query_as("SELECT password_hash IS NOT NULL, calendar_token FROM users WHERE id = ?")
            .bind(&user.id)
            .fetch_one(&s.db)
            .await?;
    let (passkeys,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM passkeys WHERE user_id = ?")
        .bind(&user.id)
        .fetch_one(&s.db)
        .await?;
    Ok(Json(Me { user, has_password, passkeys, calendar_token }))
}

async fn logout(State(s): State<AppState>, jar: CookieJar, user: CurrentUser) -> AppResult<(CookieJar, StatusCode)> {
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
        Some((_, Some(hash))) => verify_password(&body.password, hash),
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
