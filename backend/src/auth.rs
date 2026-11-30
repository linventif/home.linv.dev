//! Identification des requêtes : cookie de session (application) ou jeton d'API (`Authorization: Bearer`).

use axum::{extract::FromRequestParts, http::request::Parts};
use axum_extra::extract::cookie::{Cookie, CookieJar, SameSite};
use chrono::Duration;
use serde::Serialize;
use sqlx::FromRow;

use crate::{
    error::{AppError, AppResult},
    state::AppState,
    util::{now, random_token, sha256_hex},
};

pub const SESSION_COOKIE: &str = "hub_session";
pub const API_TOKEN_PREFIX: &str = "hub_";

#[derive(Clone, Debug, Serialize, FromRow)]
pub struct CurrentUser {
    pub id: String,
    pub username: String,
    pub email: Option<String>,
    pub name: String,
    pub color: String,
    pub role: String,
    /// Hash de la session courante (None pour un jeton d'API).
    #[sqlx(default)]
    #[serde(skip)]
    pub session: Option<String>,
}

impl CurrentUser {
    pub fn is_admin(&self) -> bool {
        self.role == "admin"
    }
}

impl FromRequestParts<AppState> for CurrentUser {
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> AppResult<Self> {
        if let Some(token) = parts
            .headers
            .get(axum::http::header::AUTHORIZATION)
            .and_then(|h| h.to_str().ok())
            .and_then(|h| h.strip_prefix("Bearer "))
        {
            return from_api_token(state, token.trim()).await;
        }

        let jar = CookieJar::from_headers(&parts.headers);
        let token = jar
            .get(SESSION_COOKIE)
            .map(|c| c.value().to_string())
            .ok_or_else(|| AppError::unauthorized("Non connecté"))?;
        let hash = sha256_hex(&token);

        let row: Option<(String, String, Option<String>, String, String, String, chrono::DateTime<chrono::Utc>)> = sqlx::query_as(
            "SELECT u.id, u.username, u.email, u.name, u.color, u.role, s.last_seen_at
             FROM sessions s JOIN users u ON u.id = s.user_id
             WHERE s.token_hash = ? AND s.expires_at > ? AND u.disabled = 0",
        )
        .bind(&hash)
        .bind(now())
        .fetch_optional(&state.db)
        .await?;
        let (id, username, email, name, color, role, last_seen) = row.ok_or_else(|| AppError::unauthorized("Session expirée"))?;

        // Session glissante : prolongée au plus une fois par heure pour limiter les écritures.
        if now() - last_seen > Duration::hours(1) {
            let expires = now() + Duration::days(state.config.session_days);
            sqlx::query("UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE token_hash = ?")
                .bind(now())
                .bind(expires)
                .bind(&hash)
                .execute(&state.db)
                .await?;
        }

        Ok(CurrentUser { id, username, email, name, color, role, session: Some(hash) })
    }
}

async fn from_api_token(state: &AppState, token: &str) -> AppResult<CurrentUser> {
    if !token.starts_with(API_TOKEN_PREFIX) {
        return Err(AppError::unauthorized("Jeton d'API invalide"));
    }
    let hash = sha256_hex(token);
    let user: Option<CurrentUser> = sqlx::query_as(
        "SELECT u.id, u.username, u.email, u.name, u.color, u.role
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
    sqlx::query(
        "INSERT INTO sessions (token_hash, user_id, method, user_agent, created_at, last_seen_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(sha256_hex(&token))
    .bind(user_id)
    .bind(method)
    .bind(user_agent.map(|ua| ua.chars().take(300).collect::<String>()))
    .bind(now())
    .bind(now())
    .bind(expires)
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
