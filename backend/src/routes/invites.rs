use axum::{
    Json, Router,
    extract::{Path, State},
    http::{HeaderMap, StatusCode, header::USER_AGENT},
    routing::{delete, get, post},
};
use axum_extra::extract::cookie::CookieJar;
use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::FromRow;

use crate::{
    auth::{AdminUser, create_session},
    error::{AppError, AppResult},
    houses::remember_house,
    routes::admin::{NewUser, insert_user, next_color},
    state::AppState,
    throttle::ClientIp,
    util::{log_activity, new_id, normalize_username, now, required, sha256_hex},
};

const INVITE_HOURS: i64 = 48;
const PEOPLE_PER_INVITE: i64 = 10;
const TRIES_PER_ADDRESS: u32 = 30;

pub fn admin_router() -> Router<AppState> {
    Router::new().route("/invites", get(list).post(create)).route("/invites/{id}", delete(cancel))
}

pub fn public_router() -> Router<AppState> {
    Router::new().route("/invite", post(look)).route("/join", post(join))
}

#[derive(Serialize, FromRow)]
struct Invite {
    id: String,
    #[serde(rename = "group")]
    member_group: String,
    expires_at: DateTime<Utc>,
    uses_left: i64,
}

async fn list(State(s): State<AppState>, _a: AdminUser) -> AppResult<Json<Vec<Invite>>> {
    Ok(Json(
        sqlx::query_as("SELECT id, member_group, expires_at, uses_left FROM invites WHERE expires_at > ? AND uses_left > 0 ORDER BY created_at DESC")
            .bind(now())
            .fetch_all(&s.db)
            .await?,
    ))
}

#[derive(Deserialize)]
struct NewInvite {
    group: String,
}

async fn create(State(s): State<AppState>, AdminUser(a): AdminUser, Json(b): Json<NewInvite>) -> AppResult<Json<Value>> {
    if b.group != "family" && b.group != "extended" {
        return Err(AppError::bad_request("Unknown group"));
    }
    let token = s.new_token();
    let id = new_id();
    let expires_at = now() + Duration::hours(INVITE_HOURS);
    sqlx::query("INSERT INTO invites (id, token_hash, member_group, created_by, created_at, expires_at, uses_left) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .bind(&id)
        .bind(sha256_hex(&token))
        .bind(&b.group)
        .bind(&a.id)
        .bind(now())
        .bind(expires_at)
        .bind(PEOPLE_PER_INVITE)
        .execute(&s.db)
        .await?;
    Ok(Json(json!({ "id": id, "url": invite_url(&s, &token)?, "expires_at": expires_at, "uses_left": PEOPLE_PER_INVITE })))
}

fn invite_url(s: &AppState, token: &str) -> AppResult<String> {
    let mut url = s.config.public_url.join("/join").map_err(AppError::internal)?;
    url.set_fragment(Some(token));
    Ok(url.into())
}

async fn cancel(State(s): State<AppState>, _a: AdminUser, Path(id): Path<String>) -> AppResult<StatusCode> {
    sqlx::query("DELETE FROM invites WHERE id = ?").bind(id).execute(&s.db).await?;
    Ok(StatusCode::NO_CONTENT)
}

fn invalid_invite() -> AppError {
    AppError::not_found("This invitation is no longer valid").with_code("invite_invalid")
}

fn slow_down_guesses(s: &AppState, ip: &str) -> AppResult<()> {
    if s.throttle.attempt(&[(format!("invite-ip:{ip}"), TRIES_PER_ADDRESS)]) {
        return Ok(());
    }
    Err(AppError::too_many("Too many tries, wait 15 minutes").with_code("too_many"))
}

#[derive(Deserialize)]
struct Look {
    invite: String,
}

async fn look(State(s): State<AppState>, ClientIp(ip): ClientIp, Json(b): Json<Look>) -> AppResult<Json<Value>> {
    slow_down_guesses(&s, &ip)?;
    let valid: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM invites WHERE token_hash = ? AND expires_at > ? AND uses_left > 0)")
        .bind(sha256_hex(&b.invite))
        .bind(now())
        .fetch_one(&s.db)
        .await?;
    if !valid {
        return Err(invalid_invite());
    }
    Ok(Json(json!({ "house": s.config.app_name })))
}

#[derive(Deserialize)]
struct Join {
    invite: String,
    name: String,
    username: String,
    password: String,
}

async fn join(
    State(s): State<AppState>,
    jar: CookieJar,
    ClientIp(ip): ClientIp,
    headers: HeaderMap,
    Json(b): Json<Join>,
) -> AppResult<(CookieJar, StatusCode)> {
    slow_down_guesses(&s, &ip)?;
    let name = required(&b.name, "name", 60)?;
    let username = normalize_username(&b.username)?;
    crate::ensure!(!b.password.is_empty(), "A password is required");
    let hash = sha256_hex(&b.invite);

    let group = take_place(&s, &hash).await?.ok_or_else(invalid_invite)?;
    let color = next_color(&s).await;
    let newcomer = NewUser { username: &username, email: None, name: &name, color, role: "member", password: Some(&b.password) };
    let id = match insert_user(&s, newcomer).await {
        Ok(id) => id,
        Err(e) => {
            give_place_back(&s, &hash).await?;
            return Err(if e.status == StatusCode::CONFLICT { e.with_code("username_taken") } else { e });
        }
    };
    sqlx::query("UPDATE users SET member_group = ? WHERE id = ?").bind(group).bind(&id).execute(&s.db).await?;
    log_activity(&s.db, Some(&id), "member", "a rejoint la maison", Some(&id)).await;

    let device = headers.get(USER_AGENT).and_then(|v| v.to_str().ok()).map(str::to_string);
    let jar = create_session(&s, jar, &id, "invite", device).await?;
    Ok((remember_house(&s.config, jar), StatusCode::CREATED))
}

async fn take_place(s: &AppState, hash: &str) -> AppResult<Option<String>> {
    Ok(sqlx::query_scalar("UPDATE invites SET uses_left = uses_left - 1 WHERE token_hash = ? AND expires_at > ? AND uses_left > 0 RETURNING member_group")
        .bind(hash)
        .bind(now())
        .fetch_optional(&s.db)
        .await?)
}

async fn give_place_back(s: &AppState, hash: &str) -> AppResult<()> {
    sqlx::query("UPDATE invites SET uses_left = uses_left + 1 WHERE token_hash = ?").bind(hash).execute(&s.db).await?;
    Ok(())
}
