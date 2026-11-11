//! Fitment Engine — Service entry point.
//!
//! Provides fast lookups for:
//!   - Vehicle identification (YMM, VIN)
//!   - Part fitment (part ↔ vehicle)
//!   - Interchange resolution (equivalent parts)

use anyhow::Result;
use axum::{routing::get, Router};
use std::net::SocketAddr;
use tower_http::{cors::CorsLayer, trace::TraceLayer};

mod config;
mod db;
mod models;
mod routes;
mod services;

use config::Config;

#[tokio::main]
async fn main() -> Result<()> {
    dotenvy::dotenv().ok();
    pp_telemetry::init("fitment-engine")?;

    let config = Config::from_env()?;
    let pool = pp_db::create_pool(&config.database_url).await?;

    // Run migrations
    sqlx::migrate!("./migrations").run(&pool).await?;
    tracing::info!("Migrations applied");

    let state = AppState {
        pool,
        config: config.clone(),
    };

    let app = Router::new()
        .route("/health", get(health))
        .nest("/api/v1", routes::router())
        .layer(TraceLayer::new_for_http())
        .layer(CorsLayer::permissive())
        .with_state(state);

    let addr: SocketAddr = format!("0.0.0.0:{}", config.port).parse()?;
    tracing::info!("🔧 Fitment Engine listening on {}", addr);

    let listener = tokio::net::TcpListener::bind(addr).await?;
    axum::serve(listener, app).await?;

    Ok(())
}

async fn health() -> impl axum::response::IntoResponse {
    pp_http::health_check("fitment-engine").await
}

#[derive(Clone)]
pub struct AppState {
    pub pool: sqlx::PgPool,
    pub config: Config,
}
