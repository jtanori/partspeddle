//! search-indexer — stub service.

use anyhow::Result;
use axum::{routing::get, Router};
use std::net::SocketAddr;
use tower_http::trace::TraceLayer;

#[tokio::main]
async fn main() -> Result<()> {
    dotenvy::dotenv().ok();
    pp_telemetry::init("search-indexer")?;

    let app = Router::new()
        .route("/health", get(health))
        .layer(TraceLayer::new_for_http());

    let addr: SocketAddr = "0.0.0.0:5007".parse()?;
    tracing::info!("🚀 search-indexer listening on {}", addr);

    let listener = tokio::net::TcpListener::bind(addr).await?;
    axum::serve(listener, app).await?;
    Ok(())
}

async fn health() -> impl axum::response::IntoResponse {
    pp_http::health_check("search-indexer").await
}
