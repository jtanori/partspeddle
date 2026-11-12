use axum::{
    extract::{Path, State},
    Json,
};
use pp_errors::AppResult;

use crate::AppState;

pub async fn get_parts_for_vehicle(
    State(_state): State<AppState>,
    // `vehicles.id` is TEXT in the schema, so this accepts a string; a
    // `Path<Uuid>` extractor rejected every real id with 400.
    Path(vehicle_id): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    Ok(Json(serde_json::json!({
        "vehicle_id": vehicle_id,
        "parts": [],
        "status": "stub"
    })))
}
