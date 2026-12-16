use axum::{Json, Router, extract::State, routing::get};
use serde_json::{Value, json};

use crate::AppState;

mod admin;
mod announcements;
pub mod auth;
mod attachments;
mod documents;
mod lots;
mod meetings;
mod site;
mod tickets;

pub fn api() -> Router<AppState> {
    Router::new()
        .route("/health", get(health))
        .route("/config", get(public_config))
        .merge(auth::router())
        .merge(announcements::router())
        .merge(tickets::router())
        .merge(attachments::router())
        .merge(meetings::router())
        .merge(site::router())
        .merge(lots::router())
        .merge(documents::router())
        .merge(admin::router())
}

async fn health() -> Json<Value> {
    Json(json!({ "status": "ok" }))
}

/// Configuration publique de l'instance (nom de la copro, bâtiments…), lue par le frontend.
async fn public_config(State(state): State<AppState>) -> Json<crate::config::CoproConfig> {
    Json(state.cfg.copro.clone())
}

pub use auth::invite_page;
