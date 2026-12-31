//! Connexion : mot de passe, code à usage unique par e-mail, passkey (WebAuthn).

use argon2::{
    Argon2,
    password_hash::{PasswordHasher, PasswordVerifier, phc::PasswordHash},
};
use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, State},
    http::{HeaderMap, StatusCode, header::USER_AGENT},
    routing::{get, post},
};
use axum_extra::extract::cookie::CookieJar;
use chrono::Duration;
use std::sync::OnceLock;
use rand::Rng;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use webauthn_rs::prelude::*;

use crate::{
    auth::{CurrentUser, SessionStatus, SessionUser, clear_session_cookie, create_session, require_passkey_policy},
    error::{AppError, AppResult},
    state::{AppState, Challenge},
    throttle::{ClientIp, Limit},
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
        .route("/verified", get(verified))
        // Anyone can call these.
        .layer(DefaultBodyLimit::max(64 * 1024))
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

fn verify_password_hash(password: &str, hash: &str) -> bool {
    password.len() <= 512 && PasswordHash::new(hash).is_ok_and(|h| Argon2::default().verify_password(password.as_bytes(), &h).is_ok())
}

/// Checks a password away from the threads that serve everyone, a few at a time. Without a hash (unknown account),
/// takes just as long, so that the time taken says nothing about who has an account.
pub async fn check_password(s: &AppState, password: String, hash: Option<String>) -> bool {
    static NOBODY: OnceLock<String> = OnceLock::new();
    let Ok(_turn) = s.hashing.acquire().await else { return false };
    tokio::task::spawn_blocking(move || match hash {
        Some(hash) => verify_password_hash(&password, &hash),
        None => {
            verify_password_hash("nobody", NOBODY.get_or_init(|| hash_password("timing-equalizer-password").unwrap_or_default()));
            false
        }
    })
    .await
    .unwrap_or(false)
}

#[derive(Serialize)]
struct AuthConfig {
    app_name: String,
    email_login: bool,
    email_delivery: bool,
    hosted: bool,
    house: Option<String>,
}

async fn config(State(s): State<AppState>) -> Json<AuthConfig> {
    Json(AuthConfig {
        app_name: s.config.app_name.clone(),
        email_login: s.config.email_login,
        email_delivery: s.mailer.is_configured(),
        hosted: s.config.house.is_some(),
        house: s.config.house.clone(),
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
    house: crate::perms::House,
    plugins: Vec<crate::plugins::Plugin>,
    /// Icon this person picked, if any.
    icon: Option<String>,
    face: Option<String>,
    has_password: bool,
    passkeys: i64,
    /// Opens the calendar without signing in: not given to a locked app.
    calendar_token: Option<String>,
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
    let (relation, avatar_at, icon, face): (Option<String>, Option<chrono::DateTime<chrono::Utc>>, Option<String>, Option<String>) =
        sqlx::query_as("SELECT relation, avatar_at, icon, face FROM users WHERE id = ?").bind(&user.id).fetch_one(&s.db).await?;
    let features = crate::perms::features_for(&s, &user.group).await?;
    let house = crate::perms::house(&s).await?;
    let open = !status.locked && !status.must_add_passkey;
    let calendar_token = open.then_some(calendar_token);
    let plugins = if open { crate::plugins::open_to(&s, &user.group) } else { vec![] };
    Ok(Json(Me { user, status, plugins, require_passkey, relation, avatar_at, features, house, icon, face, has_password, passkeys, calendar_token }))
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

/// Someone guessing from one place is stopped after 8 tries, without shutting the member out everywhere else.
/// The higher limits are for guesses spread over many accounts, or many addresses.
fn login_limits(account: &str, ip: &str) -> [Limit; 3] {
    [(format!("login:{account}|{ip}"), 8), (format!("ip:{ip}"), 40), (format!("login:{account}"), 60)]
}

/// Passkey obligatoire : une fois la passkey créée, ni le mot de passe ni un code e-mail ne suffisent.
async fn refuse_if_passkey_only(s: &AppState, user_id: &str) -> AppResult<()> {
    if require_passkey_policy(s).await? {
        let (n,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM passkeys WHERE user_id = ?").bind(user_id).fetch_one(&s.db).await?;
        if n > 0 {
            return Err(AppError::forbidden("Connexion par empreinte obligatoire").with_code("passkey_only"));
        }
    }
    Ok(())
}

async fn login_password(
    State(s): State<AppState>,
    jar: CookieJar,
    ClientIp(ip): ClientIp,
    headers: HeaderMap,
    Json(body): Json<PasswordLogin>,
) -> AppResult<(CookieJar, Json<Value>)> {
    let login = body.login.trim().to_lowercase();
    crate::ensure!(!login.is_empty(), "Identifiant requis");
    // Longest e-mail address there can be.
    crate::ensure!(login.len() <= 254, "Identifiant trop long");
    let user: Option<(String, Option<String>)> =
        sqlx::query_as("SELECT id, password_hash FROM users WHERE (username = ?1 OR email = ?1) AND disabled = 0")
            .bind(&login)
            .fetch_optional(&s.db)
            .await?;
    // The name and the e-mail of an account share the same tries.
    let account = user.as_ref().map_or(login, |(id, _)| id.clone());
    let limits = login_limits(&account, &ip);
    if !s.throttle.attempt(&limits) {
        return Err(AppError::too_many("Trop de tentatives, réessaie dans 15 minutes"));
    }
    let ok = check_password(&s, body.password, user.as_ref().and_then(|(_, hash)| hash.clone())).await;
    let Some((id, _)) = user.filter(|_| ok) else {
        return Err(AppError::unauthorized("Identifiant ou mot de passe incorrect"));
    };
    s.throttle.succeeded(&limits);
    refuse_if_passkey_only(&s, &id).await?;
    let jar = create_session(&s, jar, &id, "password", user_agent(&headers)).await?;
    Ok((jar, Json(json!({ "ok": true }))))
}

// --- Code par e-mail ------------------------------------------------------------------------

#[derive(Deserialize)]
struct EmailRequest {
    email: String,
}

const CODE_TTL_MIN: i64 = 10;

async fn email_request(State(s): State<AppState>, ClientIp(ip): ClientIp, Json(body): Json<EmailRequest>) -> AppResult<Json<Value>> {
    if !s.config.email_login {
        return Err(AppError::not_found("Connexion par e-mail désactivée"));
    }
    let email = normalize_email(&body.email)?;
    if !s.throttle.attempt(&[(format!("code:{email}"), 5), (format!("code-ip:{ip}"), 15), ("code".into(), 100)]) {
        return Err(AppError::too_many("Trop de demandes, réessaie dans 15 minutes"));
    }
    // From here on, the answer is the same whether the account exists or not, and takes the same time: the e-mail
    // leaves in the background.
    let sender = s.clone();
    tokio::spawn(async move {
        if let Err(e) = send_code(&sender, &email).await {
            tracing::error!("envoi du code impossible: {}", e.message);
        }
    });
    Ok(Json(json!({ "ok": true, "ttl_minutes": CODE_TTL_MIN })))
}

async fn send_code(s: &AppState, email: &str) -> AppResult<()> {
    if find_active_user(s, email).await?.is_none() {
        tracing::info!("code demandé pour un e-mail inconnu");
        return Ok(());
    }
    // A code that has just been sent is still on its way: no second one.
    let recent: Option<(chrono::DateTime<chrono::Utc>,)> =
        sqlx::query_as("SELECT created_at FROM email_codes WHERE email = ?").bind(email).fetch_optional(&s.db).await?;
    if recent.is_some_and(|(t,)| now() - t < Duration::seconds(45)) {
        return Ok(());
    }

    let code = format!("{:06}", rand::thread_rng().gen_range(0..1_000_000));
    sqlx::query(
        "INSERT INTO email_codes (email, code_hash, attempts, created_at, expires_at) VALUES (?, ?, 0, ?, ?)
         ON CONFLICT(email) DO UPDATE SET code_hash = excluded.code_hash, attempts = 0,
           created_at = excluded.created_at, expires_at = excluded.expires_at",
    )
    .bind(email)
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
    s.mailer.send(email, &format!("{code} — ton code {}", s.config.app_name), body).await?;
    Ok(())
}

#[derive(Deserialize)]
struct EmailVerify {
    email: String,
    code: String,
}

async fn email_verify(
    State(s): State<AppState>,
    jar: CookieJar,
    ClientIp(ip): ClientIp,
    headers: HeaderMap,
    Json(body): Json<EmailVerify>,
) -> AppResult<(CookieJar, Json<Value>)> {
    if !s.config.email_login {
        return Err(AppError::not_found("Connexion par e-mail désactivée"));
    }
    let email = normalize_email(&body.email)?;
    let code: String = body.code.chars().filter(|c| c.is_ascii_digit()).collect();
    let limits = login_limits(&email, &ip);
    if !s.throttle.attempt(&limits) {
        return Err(AppError::too_many("Trop de tentatives, réessaie dans 15 minutes"));
    }
    // Five tries per code, counted in the same step as they are read: sending many at once does not help.
    let row: Option<(String,)> = sqlx::query_as(
        "UPDATE email_codes SET attempts = attempts + 1 WHERE email = ? AND attempts < 5 AND expires_at > ? RETURNING code_hash",
    )
    .bind(&email)
    .bind(now())
    .fetch_optional(&s.db)
    .await?;
    let invalid = || AppError::unauthorized("Code invalide ou expiré");
    let (hash,) = row.ok_or_else(invalid)?;
    if sha256_hex(&format!("{email}:{code}")) != hash {
        return Err(invalid());
    }
    let used = sqlx::query("DELETE FROM email_codes WHERE email = ? AND code_hash = ?").bind(&email).bind(&hash).execute(&s.db).await?;
    if used.rows_affected() == 0 {
        return Err(invalid());
    }
    s.throttle.succeeded(&limits);
    let (id, _) = find_active_user(&s, &email).await?.ok_or_else(invalid)?;
    refuse_if_passkey_only(&s, &id).await?;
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
        .map_err(|_| AppError::unauthorized("Empreinte non reconnue"))?;
    let cred_id = b64url(cred_id);

    let row: Option<(String, String, String)> = sqlx::query_as(
        "SELECT p.id, p.passkey, u.id FROM passkeys p JOIN users u ON u.id = p.user_id
         WHERE p.credential_id = ? AND u.disabled = 0",
    )
    .bind(&cred_id)
    .fetch_optional(&s.db)
    .await?;
    let (pk_id, pk_json, user_id) = row.ok_or_else(|| AppError::unauthorized("Empreinte non reconnue"))?;
    if user_id != user_uuid.to_string() {
        return Err(AppError::unauthorized("Empreinte non reconnue"));
    }
    let mut passkey: Passkey = serde_json::from_str(&pk_json).map_err(AppError::internal)?;
    let result = s
        .webauthn
        .finish_discoverable_authentication_v2(&body.credential, state, &passkey)
        .map_err(|e| {
            tracing::info!("échec passkey: {e:?}");
            AppError::unauthorized("Empreinte refusée")
        })?;
    passkey.update_credential(&result);
    sqlx::query("UPDATE passkeys SET passkey = ?, last_used_at = ? WHERE id = ?")
        .bind(serde_json::to_string(&passkey).map_err(AppError::internal)?)
        .bind(now())
        .bind(&pk_id)
        .execute(&s.db)
        .await?;
    let jar = create_session(&s, jar, &user_id, "passkey", user_agent(&headers)).await?;
    log_activity(&s.db, Some(&user_id), "auth", "s'est connecté avec son empreinte", None).await;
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
        return Err(AppError::bad_request("Aucune empreinte sur ce compte").with_code("no_passkey"));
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
        return Err(AppError::forbidden("Utilise ton empreinte pour confirmer").with_code("passkey_only"));
    }
    let limits = [(format!("verify:{}", user.id), 8)];
    if !s.throttle.attempt(&limits) {
        return Err(AppError::too_many("Trop de tentatives, réessaie dans 15 minutes"));
    }
    let (hash,): (Option<String>,) = sqlx::query_as("SELECT password_hash FROM users WHERE id = ?").bind(&user.id).fetch_one(&s.db).await?;
    if !check_password(&s, body.password, hash).await {
        return Err(AppError::unauthorized("Mot de passe incorrect"));
    }
    s.throttle.succeeded(&limits);
    mark_verified(&s, user.session.as_deref()).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Before opening a protected download, which cannot ask for the fingerprint by itself.
async fn verified(State(s): State<AppState>, su: SessionUser) -> AppResult<StatusCode> {
    let (user, status) = su.open(&s, None).await?;
    crate::routes::vault::require_verified(&status, &user)?;
    Ok(StatusCode::NO_CONTENT)
}
