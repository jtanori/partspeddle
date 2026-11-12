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

/// `GET /api/v1/vehicles/vin/:vin`
///
/// Resolves a VIN through `vin_cache`, which the vin-engine populates when it
/// decodes one. A VIN that has never been decoded is a 404 — not a stub body —
/// so a caller can distinguish "unknown VIN" from "decoded but no vehicle
/// matched" (`vehicle_id` is nullable when decoding finds no exact match).
pub async fn get_by_vin(
    State(state): State<AppState>,
    Path(vin): Path<String>,
) -> AppResult<Json<Vehicle>> {
    let vin = vin.trim().to_uppercase();

    // All VINs are 17 characters; anything else cannot exist in vin_cache and
    // is a client error rather than a lookup miss.
    if vin.len() != 17 || !vin.chars().all(|c| c.is_ascii_alphanumeric()) {
        return Err(AppError::BadRequest(format!(
            "'{vin}' is not a 17-character VIN"
        )));
    }

    let vehicle = sqlx::query_as::<_, Vehicle>(
        r#"
        SELECT v.*
        FROM vin_cache vc
        INNER JOIN vehicles v ON vc.vehicle_id = v.id
        WHERE vc.vin = $1
        "#,
    )
    .bind(&vin)
    .fetch_optional(&state.pool)
    .await?
    .ok_or_else(|| AppError::NotFound(format!("VIN {vin} has not been decoded")))?;

    Ok(Json(vehicle))
}
