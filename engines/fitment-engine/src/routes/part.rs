use axum::{
    extract::{Path, State},
    Json,
};
use pp_errors::{AppError, AppResult};
use serde::Serialize;
use sqlx::FromRow;
use uuid::Uuid;

use crate::AppState;

#[derive(Debug, Serialize, FromRow)]
pub struct OemPartRow {
    pub id: Uuid,
    pub part_number: String,
    pub part_number_normalized: String,
    pub manufacturer: Option<String>,
    pub description: Option<String>,
    pub category_slug: Option<String>,
    pub category_name: Option<String>,
    pub category_name_es: Option<String>,
}

#[derive(Debug, Serialize, FromRow)]
pub struct CompatibleVehicle {
    pub vehicle_id: Uuid,
    pub make: String,
    pub model: String,
    pub year: i16,
    pub trim: Option<String>,
    pub submodel: Option<String>,
}

/// `GET /api/v1/parts/:part_number`
///
/// Looked up by the *normalized* number, because that is what the yard importer
/// keys on: `52119-0R050` and `521190R050` are the same part.
pub async fn get_part(
    State(state): State<AppState>,
    Path(part_number): Path<String>,
) -> AppResult<Json<OemPartRow>> {
    let normalized = normalize_part_number(&part_number);

    let part: Option<OemPartRow> = sqlx::query_as(
        r#"
        SELECT
            op.id                     AS id,
            op.part_number            AS part_number,
            op.part_number_normalized AS part_number_normalized,
            op.manufacturer           AS manufacturer,
            op.description            AS description,
            pc.slug                   AS category_slug,
            pc.name_en                AS category_name,
            pc.name_es                AS category_name_es
        FROM oem_parts op
        LEFT JOIN part_categories pc ON op.category_id = pc.id
        WHERE op.part_number_normalized = $1
        "#,
    )
    .bind(&normalized)
    .fetch_optional(&state.pool)
    .await?;

    part.map(Json)
        .ok_or_else(|| AppError::NotFound(format!("Part {part_number}")))
}

/// `GET /api/v1/parts/:part_number/vehicles`
pub async fn get_compatible_vehicles(
    State(state): State<AppState>,
    Path(part_number): Path<String>,
) -> AppResult<Json<serde_json::Value>> {
    let normalized = normalize_part_number(&part_number);

    // An unknown part must 404, not report "this part fits nothing". The INNER
    // JOIN alone cannot tell those apart: both yield zero rows.
    let exists: Option<(Uuid,)> =
        sqlx::query_as("SELECT id FROM oem_parts WHERE part_number_normalized = $1")
            .bind(&normalized)
            .fetch_optional(&state.pool)
            .await?;

    if exists.is_none() {
        return Err(AppError::NotFound(format!("Part {part_number}")));
    }

    let vehicles: Vec<CompatibleVehicle> = sqlx::query_as(
        r#"
        SELECT
            v.id       AS vehicle_id,
            v.make     AS make,
            v.model    AS model,
            v.year     AS year,
            v.trim     AS trim,
            v.submodel AS submodel
        FROM fitment f
        INNER JOIN oem_parts op ON f.oem_part_id = op.id
        INNER JOIN vehicles  v  ON f.vehicle_id  = v.id
        WHERE op.part_number_normalized = $1
        ORDER BY v.year DESC, v.make ASC, v.model ASC
        "#,
    )
    .bind(&normalized)
    .fetch_all(&state.pool)
    .await?;

    Ok(Json(serde_json::json!({
        "part_number": part_number,
        "total": vehicles.len(),
        "vehicles": vehicles,
    })))
}

/// `52119-0R050` -> `521190R050`, matching `import_inventory`'s normalisation so
/// lookups and stored rows agree.
pub(crate) fn normalize_part_number(raw: &str) -> String {
    raw.chars()
        .filter(|c| !matches!(c, '-' | ' ' | '.' | '_' | '/'))
        .collect::<String>()
        .to_uppercase()
}

#[cfg(test)]
mod tests {
    use super::normalize_part_number;

    /// Lookups must normalise exactly like the importer, or a stored
    /// `521190R050` can never be found by the printed `52119-0R050`.
    #[test]
    fn normalises_like_the_importer() {
        assert_eq!(normalize_part_number("52119-0R050"), "521190R050");
        assert_eq!(normalize_part_number("52119 0R050"), "521190R050");
        assert_eq!(normalize_part_number(" 52119.0R050 "), "521190R050");
        assert_eq!(normalize_part_number("52119/0R050"), "521190R050");
        assert_eq!(normalize_part_number("abc_123"), "ABC123");
    }
}
