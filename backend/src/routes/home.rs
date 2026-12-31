//! Maison connectée : relais vers l'API IoT (sous-module `modules/iot`, capteurs de la piscine).
//! Le hub sert de point d'entrée unique et authentifié ; l'API IoT reste la source des mesures.

use axum::{
    Json, Router,
    extract::{Query, State},
    http::StatusCode,
    routing::get,
};
use chrono::{Duration, Utc};
use serde::Deserialize;
use serde_json::{Value, json};

use crate::{
    auth::CurrentUser,
    error::{AppError, AppResult},
    state::AppState,
};

pub fn router() -> Router<AppState> {
    Router::new().route("/home", get(overview)).route("/home/pool/history", get(pool_history))
}

/// URL de l'API IoT : réglage admin (table `settings`) sinon variable `IOT_API_URL`.
pub async fn iot_base(s: &AppState) -> AppResult<Option<url::Url>> {
    let setting: Option<(String,)> =
        sqlx::query_as("SELECT value FROM settings WHERE key = 'iot_api_url'").fetch_optional(&s.db).await?;
    Ok(match setting {
        Some((v,)) if !v.trim().is_empty() => v.trim().parse().ok(),
        _ => s.config.iot_api_url.clone(),
    })
}

async fn iot_get(s: &AppState, path: &str, query: &[(&str, String)]) -> AppResult<Value> {
    let base = iot_base(s).await?.ok_or_else(|| AppError::not_found("API IoT non configurée"))?;
    let url = base.join(path).map_err(AppError::internal)?;
    if s.config.house.is_some() && !crate::net::may_reach(&url) {
        return Err(AppError::bad_request("A shared server only reaches public addresses"));
    }
    let resp = s.http.get(url).query(query).send().await.map_err(|e| {
        tracing::warn!("API IoT injoignable: {e}");
        AppError::new(StatusCode::BAD_GATEWAY, "API IoT injoignable")
    })?;
    if !resp.status().is_success() {
        return Err(AppError::new(StatusCode::BAD_GATEWAY, format!("API IoT : HTTP {}", resp.status())));
    }
    resp.json().await.map_err(|_| AppError::new(StatusCode::BAD_GATEWAY, "Réponse IoT illisible"))
}

async fn overview(State(s): State<AppState>, _u: CurrentUser) -> AppResult<Json<Value>> {
    let configured = iot_base(&s).await?.is_some();
    if !configured {
        return Ok(Json(json!({ "iot_configured": false, "pool": null })));
    }
    match iot_get(&s, "api/sensors/latest", &[]).await {
        Ok(pool) => Ok(Json(json!({ "iot_configured": true, "pool": pool }))),
        Err(e) => Ok(Json(json!({ "iot_configured": true, "pool": null, "error": e.message }))),
    }
}

#[derive(Deserialize)]
struct HistoryQuery {
    hours: Option<i64>,
}

async fn pool_history(State(s): State<AppState>, _u: CurrentUser, Query(q): Query<HistoryQuery>) -> AppResult<Json<Value>> {
    let hours = q.hours.unwrap_or(24).clamp(1, 24 * 31);
    let from = Utc::now() - Duration::hours(hours);
    Ok(Json(
        iot_get(&s, "api/sensors/history", &[("limit", "500".into()), ("from", from.to_rfc3339()), ("to", Utc::now().to_rfc3339())])
            .await?,
    ))
}
