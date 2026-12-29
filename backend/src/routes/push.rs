//! Abonnements aux notifications et préférences par événement.

use axum::{
    Json, Router,
    extract::State,
    http::{HeaderMap, StatusCode, header::USER_AGENT},
    routing::{get, post},
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::HashMap;
use web_push_native::p256::PublicKey;

use crate::{
    auth::CurrentUser,
    error::{AppError, AppResult},
    perms,
    push::{self, EVENTS, Payload},
    state::AppState,
    util::{new_id, now},
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/push/key", get(key))
        .route("/push/subscribe", post(subscribe))
        .route("/push/unsubscribe", post(unsubscribe))
        .route("/push/prefs", get(get_prefs).put(put_prefs))
        .route("/push/test", post(test))
}

async fn key(State(s): State<AppState>) -> Json<Value> {
    Json(json!({ "public_key": s.pusher.public_key_b64 }))
}

#[derive(Deserialize)]
struct Keys {
    p256dh: String,
    auth: String,
}

#[derive(Deserialize)]
struct Subscription {
    endpoint: String,
    keys: Keys,
}

async fn subscribe(
    State(s): State<AppState>,
    u: CurrentUser,
    headers: HeaderMap,
    Json(b): Json<Subscription>,
) -> AppResult<StatusCode> {
    let url: url::Url = b
        .endpoint
        .parse()
        .map_err(|_| AppError::bad_request("Abonnement invalide"))?;
    crate::ensure!(
        crate::net::is_push_server(&url)
            && url.username().is_empty()
            && url.password().is_none()
            && b.endpoint.len() <= 4096,
        "Abonnement invalide"
    );
    crate::ensure!(
        b.keys.p256dh.len() < 200 && b.keys.auth.len() < 100,
        "Abonnement invalide"
    );
    let public_key = URL_SAFE_NO_PAD
        .decode(b.keys.p256dh.trim_end_matches('='))
        .map_err(|_| AppError::bad_request("Clé d'abonnement invalide"))?;
    crate::ensure!(
        PublicKey::from_sec1_bytes(&public_key).is_ok(),
        "Clé d'abonnement invalide"
    );
    let auth = URL_SAFE_NO_PAD
        .decode(b.keys.auth.trim_end_matches('='))
        .map_err(|_| AppError::bad_request("Clé d'abonnement invalide"))?;
    crate::ensure!(auth.len() == 16, "Clé d'abonnement invalide");
    let ua = headers
        .get(USER_AGENT)
        .and_then(|v| v.to_str().ok())
        .map(|v| v.chars().take(300).collect::<String>());
    // Un même navigateur peut changer de compte : l'abonnement suit la session, et s'arrête avec elle.
    sqlx::query(
        "INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, user_agent, created_at, session) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth,
           user_agent = excluded.user_agent, session = excluded.session",
    )
    .bind(new_id())
    .bind(&u.id)
    .bind(&b.endpoint)
    .bind(&b.keys.p256dh)
    .bind(&b.keys.auth)
    .bind(ua)
    .bind(now())
    .bind(&u.session)
    .execute(&s.db)
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
struct Unsub {
    endpoint: String,
}

async fn unsubscribe(
    State(s): State<AppState>,
    u: CurrentUser,
    Json(b): Json<Unsub>,
) -> AppResult<StatusCode> {
    sqlx::query("DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?")
        .bind(b.endpoint)
        .bind(&u.id)
        .execute(&s.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn get_prefs(State(s): State<AppState>, u: CurrentUser) -> AppResult<Json<Value>> {
    let rows: Vec<(String, bool)> =
        sqlx::query_as("SELECT event, enabled FROM notification_prefs WHERE user_id = ?")
            .bind(&u.id)
            .fetch_all(&s.db)
            .await?;
    let set: HashMap<String, bool> = rows.into_iter().collect();
    let features = perms::features_for(&s, &u.group).await?;
    let (devices,): (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM push_subscriptions WHERE user_id = ?")
            .bind(&u.id)
            .fetch_one(&s.db)
            .await?;
    let events: Vec<Value> = EVENTS
        .iter()
        .filter(|(_, _, f)| push::event_available(f, &features))
        .map(|(k, label, _)| json!({ "event": k, "label": label, "enabled": set.get(*k).copied().unwrap_or(true) }))
        .collect();
    Ok(Json(json!({ "events": events, "devices": devices })))
}

async fn put_prefs(
    State(s): State<AppState>,
    u: CurrentUser,
    Json(b): Json<HashMap<String, bool>>,
) -> AppResult<StatusCode> {
    for (event, enabled) in b {
        crate::ensure!(
            EVENTS.iter().any(|(k, _, _)| *k == event),
            "Événement inconnu"
        );
        sqlx::query(
            "INSERT INTO notification_prefs (user_id, event, enabled) VALUES (?, ?, ?)
             ON CONFLICT(user_id, event) DO UPDATE SET enabled = excluded.enabled",
        )
        .bind(&u.id)
        .bind(event)
        .bind(enabled)
        .execute(&s.db)
        .await?;
    }
    Ok(StatusCode::NO_CONTENT)
}

async fn test(State(s): State<AppState>, u: CurrentUser) -> AppResult<Json<Value>> {
    let (n,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM push_subscriptions WHERE user_id = ?")
        .bind(&u.id)
        .fetch_one(&s.db)
        .await?;
    crate::ensure!(
        n > 0,
        "Aucun appareil abonné : active d'abord les notifications"
    );
    push::notify_direct(
        &s,
        u.id.clone(),
        Payload {
            title: "🔔 Ça marche !".into(),
            body: format!(
                "{}, tu recevras ici les notifications de la maison.",
                u.name.split(' ').next().unwrap_or(&u.name)
            ),
            url: "/profile".into(),
            tag: "test".into(),
        },
    );
    Ok(Json(json!({ "devices": n })))
}
