//! Shared HTTP utilities (middleware, extractors).

use axum::{http::StatusCode, response::Json};
use serde::Serialize;

#[derive(Serialize)]
pub struct HealthResponse {
    pub status: &'static str,
    pub service: String,
    pub version: &'static str,
}

pub async fn health_check(service_name: &str) -> (StatusCode, Json<HealthResponse>) {
    (
        StatusCode::OK,
        Json(HealthResponse {
            status: "ok",
            service: service_name.to_string(),
            version: env!("CARGO_PKG_VERSION"),
        }),
    )
}
