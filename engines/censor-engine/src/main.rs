//! Censor Engine — Axum server on :5003.
//!
//! Every chat message passes through here before being emitted to the other
//! party. See `lib.rs` for the redaction rules and unit tests.

use axum::{routing::{get, post}, Json, Router};
use censor_engine::{censor_message, CensorRequest, CensorResponse};
use tower_http::trace::TraceLayer;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    dotenvy::dotenv().ok();
    pp_telemetry::init("censor-engine")?;

    let app = Router::new()
        .route("/check", post(check_message))
        .route("/health", get(health))
        .layer(TraceLayer::new_for_http());

    let addr = std::env::var("CENSOR_ENGINE_BIND").unwrap_or_else(|_| "0.0.0.0:5003".to_string());
    let listener = tokio::net::TcpListener::bind(&addr).await?;
    tracing::info!(%addr, "🛡️ Censor Engine (Rust) running");
    axum::serve(listener, app).await?;

    Ok(())
}

async fn health() -> Json<serde_json::Value> {
    Json(serde_json::json!({
        "status": "ok",
        "service": "censor-engine",
        "version": env!("CARGO_PKG_VERSION"),
    }))
}

async fn check_message(Json(payload): Json<CensorRequest>) -> Json<CensorResponse> {
    let result = censor_message(&payload.text);

    if result.is_censored {
        tracing::warn!(
            matches = result.matches.len(),
            "Message censored before delivery"
        );
    }

    Json(result)
}
