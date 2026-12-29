//! Identification des requêtes : cookie de session (application) ou jeton d'API (`Authorization: Bearer`).

use axum::{
    extract::{FromRequestParts, OriginalUri},
    http::{Method, StatusCode, request::Parts},
};
use axum_extra::extract::cookie::{Cookie, CookieJar, SameSite};
use chrono::{DateTime, Duration, Utc};
use serde::Serialize;
use sqlx::FromRow;

use crate::{
    error::{AppError, AppResult},
    state::AppState,
    util::{now, random_token, sha256_hex},
};

pub const SESSION_COOKIE: &str = "hub_session";
pub const API_TOKEN_PREFIX: &str = "hub_";
/// However often it is used, a session ends one day.
const SESSION_MAX_DAYS: i64 = 365;
/// An API token nobody uses any more is one more key lying around.
pub const TOKEN_IDLE_DAYS: i64 = 90;

#[derive(Clone, Debug, Serialize, FromRow)]
pub struct CurrentUser {
    pub id: String,
    pub username: String,
    pub email: Option<String>,
    pub name: String,
    pub color: String,
    pub role: String,
    /// `family` ou `extended`.
    #[sqlx(default, rename = "member_group")]
    #[serde(rename = "group")]
    pub group: String,
    /// Hash de la session courante (None pour un jeton d'API).
    #[sqlx(default)]
    #[serde(skip)]
    pub session: Option<String>,
    #[sqlx(default)]
    #[serde(skip)]
    pub active_at: Option<DateTime<Utc>>,
}

impl CurrentUser {
    pub fn is_admin(&self) -> bool {
        self.role == "admin"
    }
}

/// État de sécurité de la session (verrou, politique passkey, vérification récente).
#[derive(Clone, Debug, Default, Serialize)]
pub struct SessionStatus {
    /// L'appli est verrouillée : déverrouillage par passkey nécessaire.
    pub locked: bool,
    /// Politique « passkey obligatoire » active et aucune passkey enregistrée.
    pub must_add_passkey: bool,
    pub passkeys: i64,
    pub lock_minutes: Option<i64>,
    #[serde(skip)]
    pub verified_at: Option<DateTime<Utc>>,
}

impl SessionStatus {
    /// Vérification forte (passkey, ou mot de passe pour un compte sans passkey) datant de moins de `minutes`.
    pub fn verified_within(&self, minutes: i64) -> bool {
        self.verified_at.is_some_and(|t| now() - t < Duration::minutes(minutes))
    }
}

/// Utilisateur de la session, sans appliquer le verrou ni la politique passkey : réservé aux routes qui
/// doivent rester accessibles dans ces états (profil courant, déconnexion, déverrouillage, ajout de passkey).
pub struct SessionUser {
    pub user: CurrentUser,
    pub status: SessionStatus,
}

#[derive(FromRow)]
struct SessionRow {
    id: String,
    username: String,
    email: Option<String>,
    name: String,
    color: String,
    role: String,
    member_group: String,
    last_seen_at: DateTime<Utc>,
    created_at: DateTime<Utc>,
    active_at: Option<DateTime<Utc>>,
    verified_at: Option<DateTime<Utc>>,
    lock_minutes: Option<i64>,
    passkeys: i64,
    require_passkey: Option<String>,
}

pub async fn require_passkey_policy(state: &AppState) -> AppResult<bool> {
    let v: Option<(String,)> = sqlx::query_as("SELECT value FROM settings WHERE key = 'require_passkey'").fetch_optional(&state.db).await?;
    Ok(v.is_some_and(|(v,)| v == "true"))
}

impl FromRequestParts<AppState> for SessionUser {
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> AppResult<Self> {
        if let Some(token) = parts
            .headers
            .get(axum::http::header::AUTHORIZATION)
            .and_then(|h| h.to_str().ok())
            .and_then(|h| h.strip_prefix("Bearer "))
        {
            // Jeton d'API : ni verrou ni empreinte, donc rien de ce qui touche au compte, aux réglages ou au coffre.
            if !token_may(&parts.method, &full_path(parts)) {
                return Err(AppError::forbidden("Un jeton d'API n'a pas accès à cette fonction").with_code("session_only"));
            }
            let user = from_api_token(state, token.trim()).await?;
            return Ok(SessionUser { user, status: SessionStatus::default() });
        }

        let jar = CookieJar::from_headers(&parts.headers);
        let token = jar
            .get(SESSION_COOKIE)
            .map(|c| c.value().to_string())
            .ok_or_else(|| AppError::unauthorized("Non connecté"))?;
        let hash = sha256_hex(&token);

        let row: Option<SessionRow> = sqlx::query_as(
            "SELECT u.id, u.username, u.email, u.name, u.color, u.role, u.member_group, s.last_seen_at, s.created_at, s.active_at, s.verified_at,
               u.lock_minutes, (SELECT COUNT(*) FROM passkeys p WHERE p.user_id = u.id) AS passkeys,
               (SELECT value FROM settings WHERE key = 'require_passkey') AS require_passkey
             FROM sessions s JOIN users u ON u.id = s.user_id
             WHERE s.token_hash = ? AND s.expires_at > ? AND s.created_at > ? AND u.disabled = 0",
        )
        .bind(&hash)
        .bind(now())
        .bind(now() - Duration::days(SESSION_MAX_DAYS))
        .fetch_optional(&state.db)
        .await?;
        let r = row.ok_or_else(|| AppError::unauthorized("Session expirée"))?;

        // Session glissante : prolongée au plus une fois par heure pour limiter les écritures.
        if now() - r.last_seen_at > Duration::hours(1) {
            let expires = now() + Duration::days(state.config.session_days);
            sqlx::query("UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE token_hash = ?")
                .bind(now())
                .bind(expires)
                .bind(&hash)
                .execute(&state.db)
                .await?;
        }

        // Verrou : seulement si l'utilisateur l'a activé et a une passkey pour déverrouiller.
        let reference = [Some(r.created_at), r.active_at, r.verified_at].into_iter().flatten().max().unwrap_or(r.created_at);
        let locked = r.passkeys > 0 && r.lock_minutes.is_some_and(|m| now() - reference > Duration::minutes(m.max(1)));
        let status = SessionStatus {
            locked,
            must_add_passkey: r.require_passkey.as_deref() == Some("true") && r.passkeys == 0,
            passkeys: r.passkeys,
            lock_minutes: r.lock_minutes,
            verified_at: r.verified_at,
        };
        let user = CurrentUser {
            id: r.id,
            username: r.username,
            email: r.email,
            name: r.name,
            color: r.color,
            role: r.role,
            group: r.member_group,
            session: Some(hash),
            active_at: r.active_at,
        };
        Ok(SessionUser { user, status })
    }
}

impl FromRequestParts<AppState> for CurrentUser {
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> AppResult<Self> {
        let path = full_path(parts);
        let session = SessionUser::from_request_parts(parts, state).await?;
        Ok(session.open(state, crate::perms::feature_for_path(&path)).await?.0)
    }
}

impl SessionUser {
    /// Everything that can keep a member out: missing fingerprint, locked app, section closed to them.
    pub async fn open(self, state: &AppState, feature: Option<&str>) -> AppResult<(CurrentUser, SessionStatus)> {
        let SessionUser { user, status } = self;
        if status.must_add_passkey {
            return Err(AppError::forbidden("Active ton empreinte pour continuer").with_code("passkey_required"));
        }
        if status.locked {
            return Err(AppError::new(StatusCode::LOCKED, "Appli verrouillée").with_code("locked"));
        }
        if let Some(feature) = feature {
            crate::perms::check(state, &user.group, feature).await?;
        }
        // Activité (pour le verrou), écrite au plus toutes les 30 s.
        if let Some(hash) = &user.session {
            if user.active_at.is_none_or(|t| now() - t > Duration::seconds(30)) {
                sqlx::query("UPDATE sessions SET active_at = ? WHERE token_hash = ?").bind(now()).bind(hash).execute(&state.db).await?;
            }
        }
        Ok((user, status))
    }
}

/// Path as asked by the client: a nested router only sees the end of it.
fn full_path(parts: &Parts) -> String {
    parts.extensions.get::<OriginalUri>().map_or_else(|| parts.uri.path(), |uri| uri.path()).to_string()
}

/// What a script may do with an API token.
fn token_may(method: &Method, path: &str) -> bool {
    let path = path.strip_prefix("/api").unwrap_or(path);
    match path.split('/').nth(1).unwrap_or("") {
        "account" | "admin" | "push" => false,
        "auth" => path == "/auth/me",
        "vault" => method == Method::GET,
        _ => true,
    }
}

/// Signs a member out everywhere, scripts included. `keep`: the session that asks for it.
pub async fn revoke_access(state: &AppState, user_id: &str, keep: Option<&str>) -> AppResult<()> {
    sqlx::query("DELETE FROM sessions WHERE user_id = ? AND token_hash IS NOT ?").bind(user_id).bind(keep).execute(&state.db).await?;
    sqlx::query("DELETE FROM api_tokens WHERE user_id = ?").bind(user_id).execute(&state.db).await?;
    // Phones subscribed by a version that did not tie them to a session.
    sqlx::query("DELETE FROM push_subscriptions WHERE user_id = ? AND session IS NULL").bind(user_id).execute(&state.db).await?;
    Ok(())
}

async fn from_api_token(state: &AppState, token: &str) -> AppResult<CurrentUser> {
    if !token.starts_with(API_TOKEN_PREFIX) {
        return Err(AppError::unauthorized("Jeton d'API invalide"));
    }
    let hash = sha256_hex(token);
    let user: Option<CurrentUser> = sqlx::query_as(
        "SELECT u.id, u.username, u.email, u.name, u.color, u.role, u.member_group
         FROM api_tokens t JOIN users u ON u.id = t.user_id
         WHERE t.token_hash = ? AND u.disabled = 0",
    )
    .bind(&hash)
    .fetch_optional(&state.db)
    .await?;
    let user = user.ok_or_else(|| AppError::unauthorized("Jeton d'API invalide"))?;
    sqlx::query("UPDATE api_tokens SET last_used_at = ? WHERE token_hash = ?")
        .bind(now())
        .bind(&hash)
        .execute(&state.db)
        .await?;
    Ok(user)
}

/// Utilisateur administrateur (rejette les autres avec 403).
pub struct AdminUser(pub CurrentUser);

impl FromRequestParts<AppState> for AdminUser {
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> AppResult<Self> {
        let user = CurrentUser::from_request_parts(parts, state).await?;
        if !user.is_admin() {
            return Err(AppError::forbidden("Réservé aux administrateurs"));
        }
        Ok(AdminUser(user))
    }
}

/// Admin who has just shown their fingerprint: for what gives access to everything at once.
pub struct SureAdmin(pub CurrentUser);

impl FromRequestParts<AppState> for SureAdmin {
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> AppResult<Self> {
        let (user, status) = SessionUser::from_request_parts(parts, state).await?.open(state, None).await?;
        if !user.is_admin() {
            return Err(AppError::forbidden("Réservé aux administrateurs"));
        }
        crate::routes::vault::require_verified(&status, &user)?;
        Ok(SureAdmin(user))
    }
}

/// Crée une session et renvoie le cookie à poser.
pub async fn create_session(
    state: &AppState,
    jar: CookieJar,
    user_id: &str,
    method: &str,
    user_agent: Option<String>,
) -> AppResult<CookieJar> {
    let token = random_token();
    let expires = now() + Duration::days(state.config.session_days);
    // Connexion par passkey = vérification forte. Par mot de passe/e-mail : seulement si le compte n'a pas de passkey.
    let (passkeys,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM passkeys WHERE user_id = ?").bind(user_id).fetch_one(&state.db).await?;
    let verified = (method == "passkey" || passkeys == 0).then(now);
    sqlx::query(
        "INSERT INTO sessions (token_hash, user_id, method, user_agent, created_at, last_seen_at, expires_at, active_at, verified_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(sha256_hex(&token))
    .bind(user_id)
    .bind(method)
    .bind(user_agent.map(|ua| ua.chars().take(300).collect::<String>()))
    .bind(now())
    .bind(now())
    .bind(expires)
    .bind(now())
    .bind(verified)
    .execute(&state.db)
    .await?;
    sqlx::query("UPDATE users SET last_login_at = ? WHERE id = ?")
        .bind(now())
        .bind(user_id)
        .execute(&state.db)
        .await?;

    let cookie = Cookie::build((SESSION_COOKIE, token))
        .path("/")
        .http_only(true)
        .secure(state.config.secure_cookies())
        .same_site(SameSite::Lax)
        .max_age(time::Duration::days(state.config.session_days))
        .build();
    Ok(jar.add(cookie))
}

pub fn clear_session_cookie(jar: CookieJar) -> CookieJar {
    jar.remove(Cookie::build(SESSION_COOKIE).path("/").build())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tokens_stay_away_from_accounts_and_settings() {
        for path in ["/api/account/passkeys/start", "/api/account", "/api/admin/backup", "/api/auth/verify/password", "/api/auth/logout", "/api/push/subscribe"] {
            assert!(!token_may(&Method::GET, path) && !token_may(&Method::POST, path), "{path}");
        }
        assert!(token_may(&Method::GET, "/api/vault") && !token_may(&Method::PATCH, "/api/vault/1"));
        for path in ["/api/auth/me", "/api/cars", "/api/dashboard", "/api/devices/1/actions/on"] {
            assert!(token_may(&Method::GET, path), "{path}");
        }
    }
}
