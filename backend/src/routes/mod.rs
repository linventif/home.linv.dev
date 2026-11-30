pub mod account;
pub mod admin;
pub mod auth;
pub mod calendar;
pub mod cars;
pub mod dashboard;
pub mod home;
pub mod issues;
pub mod notes;

use axum::{Json, Router, routing::get};
use serde_json::json;

use crate::{error::AppError, state::AppState};

pub fn api_router() -> Router<AppState> {
    Router::new()
        .route("/health", get(|| async { Json(json!({ "ok": true, "version": env!("CARGO_PKG_VERSION") })) }))
        .nest("/auth", auth::router())
        .nest("/account", account::router())
        .nest("/admin", admin::router())
        .merge(dashboard::router())
        .merge(cars::router())
        .merge(calendar::router())
        .merge(calendar::public_router())
        .merge(notes::router())
        .merge(issues::router())
        .merge(home::router())
        .fallback(|| async { AppError::not_found("Route d'API inconnue") })
}
