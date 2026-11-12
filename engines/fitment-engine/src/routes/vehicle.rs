use axum::{
    extract::{Path, State},
    Json,
};
use pp_errors::{AppError, AppResult};
use uuid::Uuid;

use crate::{models::vehicle::Vehicle, AppState};

/// `vehicles.id` is a UUID in this branch's schema. Extracting a `Uuid`
/// directly also rejects a malformed id with a 400 before the query runs;
/// binding a `String` against a `uuid` column would fail in Postgres instead
/// ("operator does not exist: uuid = text").
pub async fn get_vehicle(
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
) -> AppResult<Json<Vehicle>> {
    let vehicle = sqlx::query_as::<_, Vehicle>("SELECT * FROM vehicles WHERE id = $1")
        .bind(id)
        .fetch_optional(&state.pool)
        .await?
        .ok_or_else(|| AppError::NotFound(format!("Vehicle {id}")))?;

    Ok(Json(vehicle))
}

/// Deliberately does not take `State`: it returns a stub until the vin-engine
/// call is wired up. Taking an unused extractor produced a clippy warning.
pub async fn get_by_vin(Path(vin): Path<String>) -> AppResult<Json<serde_json::Value>> {
    // TODO: Call vin-engine service for decode
    // For now, return stub
    Ok(Json(serde_json::json!({
        "vin": vin,
        "status": "not_implemented",
        "message": "VIN decoding will call vin-engine service"
    })))
}
