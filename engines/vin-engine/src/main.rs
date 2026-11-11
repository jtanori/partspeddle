//! VIN Engine — VIN decoding and validation service.

use anyhow::Result;
use axum::{
    extract::Path,
    routing::get,
    Json, Router,
};
use pp_errors::{AppError, AppResult};
use serde::{Deserialize, Serialize};
use std::net::SocketAddr;
use tower_http::trace::TraceLayer;

mod validator;

#[tokio::main]
async fn main() -> Result<()> {
    dotenvy::dotenv().ok();
    pp_telemetry::init("vin-engine")?;

    let port: u16 = std::env::var("VIN_ENGINE_PORT")
        .unwrap_or_else(|_| "5002".to_string())
        .parse()?;

    let app = Router::new()
        .route("/health", get(health))
        .route("/api/v1/vin/:vin/validate", get(validate_vin))
        .route("/api/v1/vin/:vin/decode", get(decode_vin))
        .layer(TraceLayer::new_for_http());

    let addr: SocketAddr = format!("0.0.0.0:{}", port).parse()?;
    tracing::info!("🔍 VIN Engine listening on {}", addr);

    let listener = tokio::net::TcpListener::bind(addr).await?;
    axum::serve(listener, app).await?;

    Ok(())
}

async fn health() -> impl axum::response::IntoResponse {
    pp_http::health_check("vin-engine").await
}

#[derive(Serialize)]
struct ValidationResult {
    vin: String,
    valid: bool,
    errors: Vec<String>,
}

async fn validate_vin(Path(vin): Path<String>) -> AppResult<Json<ValidationResult>> {
    let (valid, errors) = validator::validate(&vin);
    Ok(Json(ValidationResult {
        vin,
        valid,
        errors,
    }))
}

#[derive(Serialize)]
struct DecodeResult {
    vin: String,
    make: Option<String>,
    model: Option<String>,
    year: Option<i32>,
    trim: Option<String>,
    raw: serde_json::Value,
}

async fn decode_vin(Path(vin): Path<String>) -> AppResult<Json<DecodeResult>> {
    let (valid, errors) = validator::validate(&vin);
    if !valid {
        return Err(AppError::BadRequest(format!("Invalid VIN: {:?}", errors)));
    }

    // Call NHTSA API
    let nhtsa_base = std::env::var("NHTSA_API_BASE")
        .unwrap_or_else(|_| "https://vpic.nhtsa.dot.gov/api".to_string());
    let url = format!("{}/vehicles/DecodeVin/{}?format=json", nhtsa_base, vin);

    let response = reqwest::get(&url)
        .await
        .map_err(|e| AppError::External(e.to_string()))?
        .json::<serde_json::Value>()
        .await
        .map_err(|e| AppError::External(e.to_string()))?;

    // Extract key fields from NHTSA response
    let results = response.get("Results").and_then(|r| r.as_array());

    let mut make = None;
    let mut model = None;
    let mut year = None;
    let mut trim = None;

    if let Some(arr) = results {
        for item in arr {
            let variable = item.get("Variable").and_then(|v| v.as_str()).unwrap_or("");
            let value = item.get("Value").and_then(|v| v.as_str());
            match variable {
                "Make" => make = value.map(String::from),
                "Model" => model = value.map(String::from),
                "Model Year" => year = value.and_then(|v| v.parse().ok()),
                "Trim" => trim = value.map(String::from),
                _ => {}
            }
        }
    }

    Ok(Json(DecodeResult {
        vin,
        make,
        model,
        year,
        trim,
        raw: response,
    }))
}
