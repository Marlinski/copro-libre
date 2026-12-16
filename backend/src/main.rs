use std::sync::Arc;

use axum::Router;
use sqlx::postgres::PgPoolOptions;
use tower_http::{
    services::{ServeDir, ServeFile},
    trace::TraceLayer,
};
use tracing_subscriber::EnvFilter;
use uuid::Uuid;

mod auth;
mod config;
mod error;
mod connectors;
mod mail;
mod routes;

use config::Config;
use mail::Mailer;

#[derive(Clone)]
pub struct AppState {
    pub db: sqlx::PgPool,
    pub cfg: Arc<Config>,
    pub mailer: Arc<Mailer>,
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let dotenv = dotenvy::dotenv();
    tracing_subscriber::fmt()
        .with_env_filter(EnvFilter::try_from_default_env().unwrap_or_else(|_| "info,sqlx=warn".into()))
        .init();
    match dotenv {
        Err(e) if !e.not_found() => anyhow::bail!("fichier .env invalide : {e}"),
        _ => {}
    }

    let cfg = Config::from_env()?;
    let db = PgPoolOptions::new().max_connections(10).connect(&cfg.database_url).await?;
    sqlx::migrate!("./migrations").run(&db).await?;

    match std::env::args().nth(1).as_deref() {
        Some("import-ics") => return connectors::ics::run(&db, &cfg).await,
        Some(other) => anyhow::bail!("commande inconnue : {other} (disponible : import-ics)"),
        None => {}
    }

    bootstrap_admin(&db, &cfg).await?;

    let state = AppState { mailer: Arc::new(Mailer::from_config(&cfg)?), db, cfg: Arc::new(cfg) };

    let api = routes::api().fallback(|| async { (axum::http::StatusCode::NOT_FOUND, axum::Json(serde_json::json!({ "error": "route inconnue" }))) });
    let mut app = Router::new()
        .nest("/api", api)
        .route("/i/{code}", axum::routing::get(routes::invite_page));
    // En production, le backend sert aussi le build statique du frontend (SPA).
    if let Some(dir) = &state.cfg.frontend_dir {
        app = app.fallback_service(ServeDir::new(dir).fallback(ServeFile::new(dir.join("index.html"))));
    }
    let app = app.layer(TraceLayer::new_for_http()).with_state(state.clone());

    let listener = tokio::net::TcpListener::bind(&state.cfg.bind_addr).await?;
    tracing::info!("écoute sur http://{}", state.cfg.bind_addr);
    axum::serve(listener, app)
        .with_graceful_shutdown(async { let _ = tokio::signal::ctrl_c().await; })
        .await?;
    Ok(())
}

/// Crée le premier administrateur (ADMIN_EMAIL) s'il n'existe pas encore.
async fn bootstrap_admin(db: &sqlx::PgPool, cfg: &Config) -> anyhow::Result<()> {
    let Some(email) = &cfg.admin_email else { return Ok(()) };
    let res = sqlx::query(
        "INSERT INTO users (id, email, display_name, role, status, consent_at)
         VALUES ($1, $2, $3, 'admin', 'active', now())
         ON CONFLICT (email) DO NOTHING",
    )
    .bind(Uuid::new_v4())
    .bind(email)
    .bind(&cfg.admin_name)
    .execute(db)
    .await?;
    if res.rows_affected() == 1 {
        tracing::info!(%email, "administrateur initial créé");
    }
    Ok(())
}
