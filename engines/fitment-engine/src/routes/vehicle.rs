use axum::{
    extract::{Path, State},
    Json,
};
use pp_errors::{AppError, AppResult};
use uuid::Uuid;

use crate::{models::vehicle::Vehicle, AppState};

pub async fn get_vehicle(
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
) -> AppResult<Json<Vehicle>> {
    let vehicle = sqlx::query_as::<_, Vehicle>(
        "SELECT * FROM vehicles WHERE id = $1"
    )
    .bind(id)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::NotFound(format!("Vehicle {}", id)))?;

    Ok(Json(vehicle))
}

pub async fn get_by_vin(
    State(state): State<AppState>,
    Path(vin): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    // TODO: Call vin-engine service for decode
    // For now, return stub
    Ok(Json(serde_json::json!({
        "vin": vin,
        "status": "not_implemented",
        "message": "VIN decoding will call vin-engine service"
    })))
}
