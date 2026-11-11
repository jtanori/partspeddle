use axum::{
    extract::{Path, State},
    Json,
};
use pp_errors::AppResult;

use crate::AppState;

pub async fn get_part(
    State(_state): State<AppState>,
    Path(part_number): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    Ok(Json(serde_json::json!({
        "part_number": part_number,
        "status": "stub"
    })))
}

pub async fn get_compatible_vehicles(
    State(_state): State<AppState>,
    Path(part_number): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    Ok(Json(serde_json::json!({
        "part_number": part_number,
        "vehicles": [],
        "status": "stub"
    })))
}
