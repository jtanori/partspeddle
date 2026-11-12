//! Image Pipeline — Axum service on :5006 (Issue #5).
//!
//! Decoding and resizing are CPU-bound, so every image is processed inside
//! `tokio::task::spawn_blocking`. Doing the work inline would stall the
//! reactor and, at 10 concurrent high-res photos, blow the <200ms budget.

use axum::{
    extract::{DefaultBodyLimit, Multipart},
    http::StatusCode,
    routing::{get, post},
    Json, Router,
};
use image_pipeline::{render_renditions, MAX_UPLOAD_BYTES};
use serde::Serialize;
use tower_http::trace::TraceLayer;

#[derive(Serialize)]
struct RenditionSummary {
    name: &'static str,
    width: u32,
    height: u32,
    byte_len: usize,
}

#[derive(Serialize)]
struct UploadResponse {
    renditions: Vec<RenditionSummary>,
    processing_ms: u128,
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    dotenvy::dotenv().ok();
    pp_telemetry::init("image-pipeline")?;

    let app = Router::new()
        .route("/upload", post(upload_image))
        .route("/health", get(health))
        .layer(DefaultBodyLimit::max(MAX_UPLOAD_BYTES))
        .layer(TraceLayer::new_for_http());

    let addr = std::env::var("IMAGE_PIPELINE_BIND").unwrap_or_else(|_| "0.0.0.0:5006".to_string());
    let listener = tokio::net::TcpListener::bind(&addr).await?;
    tracing::info!(%addr, "🖼️ Image Pipeline running");
    axum::serve(listener, app).await?;
    Ok(())
}

async fn health() -> Json<serde_json::Value> {
    Json(serde_json::json!({
        "status": "ok",
        "service": "image-pipeline",
        "version": env!("CARGO_PKG_VERSION"),
    }))
}

async fn upload_image(
    mut multipart: Multipart,
) -> Result<Json<UploadResponse>, (StatusCode, Json<serde_json::Value>)> {
    while let Some(field) = multipart.next_field().await.map_err(internal)? {
        let name = field.name().unwrap_or_default().to_string();
        if name != "image" && name != "file" {
            continue;
        }

        let data = field.bytes().await.map_err(internal)?;
        let started = std::time::Instant::now();

        // Off the reactor: decode + 3 resizes is pure CPU work.
        let rendered = tokio::task::spawn_blocking(move || render_renditions(&data))
            .await
            .map_err(internal)?;

        let rendered = match rendered {
            Ok(r) => r,
            Err(e) => {
                return Err((
                    StatusCode::UNPROCESSABLE_ENTITY,
                    Json(serde_json::json!({ "error": e.to_string(), "code": "INVALID_IMAGE" })),
                ));
            }
        };

        let summaries = rendered
            .iter()
            .map(|r| RenditionSummary {
                name: r.name,
                width: r.width,
                height: r.height,
                byte_len: r.bytes.len(),
            })
            .collect();

        let elapsed = started.elapsed();
        tracing::info!(?elapsed, "Renditions generated");

        // Uploading the rendered bytes to S3/R2 happens here in production.
        return Ok(Json(UploadResponse {
            renditions: summaries,
            processing_ms: elapsed.as_millis(),
        }));
    }

    Err((
        StatusCode::BAD_REQUEST,
        Json(serde_json::json!({ "error": "No image field", "code": "MISSING_FILE" })),
    ))
}

fn internal<E: std::fmt::Display>(e: E) -> (StatusCode, Json<serde_json::Value>) {
    tracing::error!(error = %e, "image pipeline failure");
    (
        StatusCode::INTERNAL_SERVER_ERROR,
        Json(serde_json::json!({ "error": "Internal error", "code": "INTERNAL_ERROR" })),
    )
}
