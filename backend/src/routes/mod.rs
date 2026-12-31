pub mod account;
pub mod admin;
pub mod auth;
pub mod calendar;
pub mod clips;
pub mod cars;
pub mod chat;
pub mod chores;
pub mod dashboard;
pub mod devices;
pub mod home;
pub mod inventory;
pub mod invites;
pub mod iot_alerts;
pub mod issues;
pub mod notes;
pub mod photos;
pub mod push;
pub mod rules;
pub mod shopping;
pub mod vault;

use axum::{Json, Router, routing::get};
use serde_json::json;

use crate::{error::AppError, state::AppState};

pub fn api_router() -> Router<AppState> {
    Router::new()
        .route("/health", get(|| async { Json(json!({ "ok": true, "version": env!("CARGO_PKG_VERSION") })) }))
        .nest("/auth", auth::router().merge(invites::public_router()))
        .nest("/account", account::router())
        .nest("/admin", admin::router().merge(devices::admin_router()).merge(invites::admin_router()))
        .merge(dashboard::router())
        .merge(cars::router())
        .merge(chat::router())
        .merge(chores::router())
        .merge(rules::router())
        .merge(calendar::router())
        .merge(calendar::public_router())
        .merge(notes::router())
        .merge(shopping::router())
        .merge(inventory::router())
        .merge(iot_alerts::router())
        .merge(vault::router())
        .merge(crate::plugins::router())
        .merge(push::router())
        .merge(photos::router())
        .merge(clips::router())
        .merge(devices::member_router())
        .merge(devices::device_router())
        .merge(issues::router())
        .merge(home::router())
        .merge(crate::mcp::router())
        .fallback(|| async { AppError::not_found("Route d'API inconnue") })
}
