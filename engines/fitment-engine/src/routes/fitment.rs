use axum::{
    extract::{Path, State},
    Json,
};
use pp_errors::AppResult;
use rust_decimal::Decimal;
use serde::Serialize;
use sqlx::FromRow;
use uuid::Uuid;

use crate::AppState;

/// One OEM part known to fit a vehicle, with its bilingual category label.
///
/// `vehicles.id`, `oem_parts.id` and `fitment.id` are all UUID in this branch's
/// schema, and `fitment.confidence` is NUMERIC(3,2) — hence `Uuid` and
/// `Decimal` rather than `String`/`f64`.
#[derive(Debug, Serialize, FromRow)]
pub struct FitmentPart {
    pub part_id: Uuid,
    pub part_number: String,
    pub manufacturer: Option<String>,
    pub description: Option<String>,
    pub category_slug: Option<String>,
    pub category_name: Option<String>,
    pub category_name_es: Option<String>,
    pub position: Option<String>,
    pub confidence: Decimal,
    pub verified_at: Option<chrono::DateTime<chrono::Utc>>,
}

#[derive(Debug, Serialize)]
pub struct VehicleFitmentResponse {
    pub vehicle_id: Uuid,
    pub total: usize,
    pub parts: Vec<FitmentPart>,
}

/// `GET /api/v1/fitment/vehicle/:vehicle_id/parts`
///
/// Returns every part with a fitment row for the vehicle, best-confidence first.
/// A missing vehicle is a 404 rather than an empty list, so a typo'd id is not
/// mistaken for "this vehicle has no compatible parts".
pub async fn get_parts_for_vehicle(
    State(state): State<AppState>,
    Path(vehicle_id): Path<Uuid>,
) -> AppResult<Json<VehicleFitmentResponse>> {
    let exists: Option<(Uuid,)> = sqlx::query_as("SELECT id FROM vehicles WHERE id = $1")
        .bind(vehicle_id)
        .fetch_optional(&state.pool)
        .await?;

    if exists.is_none() {
        return Err(pp_errors::AppError::NotFound(format!(
            "Vehicle {vehicle_id}"
        )));
    }

    let parts: Vec<FitmentPart> = sqlx::query_as(
        r#"
        SELECT
            op.id                AS part_id,
            op.part_number       AS part_number,
            op.manufacturer      AS manufacturer,
            op.description       AS description,
            pc.slug              AS category_slug,
            pc.name_en           AS category_name,
            pc.name_es           AS category_name_es,
            f.position           AS position,
            f.confidence         AS confidence,
            f.verified_at        AS verified_at
        FROM fitment f
        INNER JOIN oem_parts op      ON f.oem_part_id = op.id
        LEFT  JOIN part_categories pc ON op.category_id = pc.id
        WHERE f.vehicle_id = $1
        ORDER BY f.confidence DESC, op.part_number ASC
        "#,
    )
    .bind(vehicle_id)
    .fetch_all(&state.pool)
    .await?;

    Ok(Json(VehicleFitmentResponse {
        vehicle_id,
        total: parts.len(),
        parts,
    }))
}
