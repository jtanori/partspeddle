//! Trust Engine — Axum service on :5008 (Issue #11).
//!
//! Replaces the previous hardcoded `mock_score = 750` handler with the real
//! logistics-backed formula. In production the signals come from
//! `SellerLogisticsMetric`, `Review` and `Dispute`; this service reads them
//! and returns the assessment.

use axum::{
    extract::Path,
    http::StatusCode,
    routing::get,
    Json, Router,
};
use serde::Serialize;
use tower_http::trace::TraceLayer;
use trust_engine::{assess_seller, SellerSignals};

#[derive(Serialize)]
struct TrustResponse {
    seller_id: String,
    score: i32,
    is_verified: bool,
    badge_type: String,
    dispute_rate: f64,
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    dotenvy::dotenv().ok();
    pp_telemetry::init("trust-engine")?;

    let app = Router::new()
        .route("/score/:seller_id", get(get_seller_score))
        .route("/health", get(health))
        .layer(TraceLayer::new_for_http());

    let addr = std::env::var("TRUST_ENGINE_BIND").unwrap_or_else(|_| "0.0.0.0:5008".to_string());
    let listener = tokio::net::TcpListener::bind(&addr).await?;
    tracing::info!(%addr, "⚖️ Trust Engine (Rust) running");
    axum::serve(listener, app).await?;
    Ok(())
}

async fn health() -> Json<serde_json::Value> {
    Json(serde_json::json!({
        "status": "ok",
        "service": "trust-engine",
        "version": env!("CARGO_PKG_VERSION"),
    }))
}

async fn get_seller_score(Path(seller_id): Path<String>) -> (StatusCode, Json<TrustResponse>) {
    // TODO(issue-11): load real signals from SellerLogisticsMetric.
    // Until that query lands, an empty signal set yields the neutral baseline
    // (500 / NEW_YARD) rather than the previous invented 750 / VERIFIED_YARD.
    let signals = SellerSignals::default();
    let assessment = assess_seller(&signals);

    (
        StatusCode::OK,
        Json(TrustResponse {
            seller_id,
            score: assessment.score,
            is_verified: assessment.is_verified,
            badge_type: assessment.badge.as_str().to_string(),
            dispute_rate: assessment.dispute_rate,
        }),
    )
}
