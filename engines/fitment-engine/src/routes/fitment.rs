use axum::{
    extract::{Path, Query, State},
    Json,
};
use pp_errors::{AppError, AppResult};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use sqlx::FromRow;
use std::time::Instant;
use uuid::Uuid;

use crate::{routes::part::normalize_part_number, AppState};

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
/// One round trip on the common path. The extra existence query only runs when
/// the result set is empty, so a genuinely part-less vehicle pays for it but a
/// populated one does not — the previous version always ran two queries.
///
/// A missing vehicle is a 404 rather than an empty list, so a typo'd id is not
/// mistaken for "this vehicle has no compatible parts".
pub async fn get_parts_for_vehicle(
    State(state): State<AppState>,
    Path(vehicle_id): Path<Uuid>,
) -> AppResult<Json<VehicleFitmentResponse>> {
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

    if parts.is_empty() {
        let exists: Option<(Uuid,)> = sqlx::query_as("SELECT id FROM vehicles WHERE id = $1")
            .bind(vehicle_id)
            .fetch_optional(&state.pool)
            .await?;

        if exists.is_none() {
            return Err(AppError::NotFound(format!("Vehicle {vehicle_id}")));
        }
    }

    Ok(Json(VehicleFitmentResponse {
        vehicle_id,
        total: parts.len(),
        parts,
    }))
}

#[derive(Debug, Deserialize)]
pub struct VerifyQuery {
    pub vehicle_id: Uuid,
    pub part_number: String,
}

#[derive(Debug, Serialize, FromRow)]
pub struct VerifyRow {
    pub confidence: Decimal,
    pub position: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct VerifyResponse {
    pub vehicle_id: Uuid,
    pub part_number_normalized: String,
    /// `false` means "this part does not fit this vehicle" — a normal answer,
    /// not an error. An unknown vehicle or part is still a 404.
    pub fits: bool,
    pub confidence: Option<Decimal>,
    pub position: Option<String>,
    /// Server-side query time. The issue targets <20ms per verification, so the
    /// number is returned rather than inferred.
    pub elapsed_us: u128,
}

/// `GET /api/v1/fitment/verify?vehicle_id=<uuid>&part_number=<number>`
///
/// Point check for a single `(vehicle, part)` pair, which is what checkout and
/// listing flows actually ask. Cheaper and more explicit than fetching every
/// part for the vehicle and scanning client-side.
pub async fn verify_fitment(
    State(state): State<AppState>,
    Query(q): Query<VerifyQuery>,
) -> AppResult<Json<VerifyResponse>> {
    let normalized = normalize_part_number(&q.part_number);
    let started = Instant::now();

    let vehicle: Option<(Uuid,)> = sqlx::query_as("SELECT id FROM vehicles WHERE id = $1")
        .bind(q.vehicle_id)
        .fetch_optional(&state.pool)
        .await?;

    if vehicle.is_none() {
        return Err(AppError::NotFound(format!("Vehicle {}", q.vehicle_id)));
    }

    let row: Option<VerifyRow> = sqlx::query_as(
        r#"
        SELECT f.confidence, f.position
        FROM fitment f
        INNER JOIN oem_parts op ON f.oem_part_id = op.id
        WHERE f.vehicle_id = $1 AND op.part_number_normalized = $2
        LIMIT 1
        "#,
    )
    .bind(q.vehicle_id)
    .bind(&normalized)
    .fetch_optional(&state.pool)
    .await?;

    let elapsed_us = started.elapsed().as_micros();

    Ok(Json(VerifyResponse {
        vehicle_id: q.vehicle_id,
        part_number_normalized: normalized,
        fits: row.is_some(),
        confidence: row.as_ref().map(|r| r.confidence),
        position: row.and_then(|r| r.position),
        elapsed_us,
    }))
}
