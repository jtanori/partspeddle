use axum::{
    extract::{Path, State},
    Json,
};
use pp_errors::AppResult;
use uuid::Uuid;

use crate::AppState;

pub async fn get_parts_for_vehicle(
    State(_state): State<AppState>,
    Path(vehicle_id): Path<Uuid>,
) -> AppResult<Json<serde_json::Value>> {
    Ok(Json(serde_json::json!({
        "vehicle_id": vehicle_id,
        "parts": [],
        "status": "stub"
    })))
}
