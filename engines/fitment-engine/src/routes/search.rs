//! Fitment search — the core query endpoint.
//!
//! Supports:
//!   - Text search by category + YMM
//!   - Filtering by engine, trim
//!   - Returns matching OEM parts with confidence scores

use axum::{
    extract::{Query, State},
    Json,
};
use pp_errors::AppResult;
use serde::{Deserialize, Serialize};
use sqlx::FromRow;

use crate::AppState;

// `Serialize` is required: `SearchResponse` embeds this struct, and a struct
// cannot derive `Serialize` if a field's type does not implement it.
#[derive(Debug, Deserialize, Serialize)]
pub struct SearchQuery {
    pub q: Option<String>,
    pub category: Option<String>,
    pub make: Option<String>,
    pub model: Option<String>,
    pub year: Option<i32>,
    pub trim: Option<String>,
    #[serde(default = "default_limit")]
    pub limit: i64,
}

fn default_limit() -> i64 {
    50
}

/// One row of the fitment search join.
///
/// Column types follow the real schema (see `models/vehicle.rs`):
/// `oem_parts.id` / `vehicles.id` / `fitment.id` are TEXT, `vehicles.year` is
/// INTEGER, and `fitment.confidence` is DOUBLE PRECISION. Declaring them as
/// Uuid / i16 / Decimal caused:
///
///     the trait bound `Decimal: sqlx::Decode<'_, Postgres>` is not satisfied
///
/// because a DOUBLE PRECISION column can never decode into `Decimal`.
#[derive(Debug, Serialize, FromRow)]
pub struct SearchResult {
    pub part_id: String,
    pub part_number: String,
    pub manufacturer: Option<String>,
    pub category_name: Option<String>,
    pub vehicle_id: String,
    pub make: String,
    pub model: String,
    pub year: i32,
    pub trim: Option<String>,
    pub confidence: f64,
}

#[derive(Debug, Serialize)]
pub struct SearchResponse {
    pub query: SearchQuery,
    pub total: usize,
    pub results: Vec<SearchResult>,
}

pub async fn search(
    State(state): State<AppState>,
    Query(query): Query<SearchQuery>,
) -> AppResult<Json<SearchResponse>> {
    // Build dynamic query based on provided filters
    let results: Vec<SearchResult> = sqlx::query_as(
        r#"
        SELECT 
            op.id as part_id,
            op.part_number,
            op.manufacturer,
            pc.name as category_name,
            v.id as vehicle_id,
            v.make,
            v.model,
            v.year,
            v.trim,
            f.confidence
        FROM fitment f
        INNER JOIN oem_parts op ON f.oem_part_id = op.id
        INNER JOIN vehicles v ON f.vehicle_id = v.id
        LEFT JOIN part_categories pc ON op.category_id = pc.id
        WHERE
            ($1::text IS NULL OR pc.slug = $1 OR $1 = ANY(pc.aliases))
            AND ($2::text IS NULL OR v.make ILIKE $2)
            AND ($3::text IS NULL OR v.model ILIKE $3)
            AND ($4::int4 IS NULL OR v.year = $4)
            AND ($5::text IS NULL OR v.trim ILIKE $5)
        ORDER BY f.confidence DESC, v.year DESC
        LIMIT $6
        "#,
    )
    .bind(&query.category)
    .bind(query.make.as_deref().map(|s| s.to_uppercase()))
    .bind(query.model.as_deref())
    .bind(query.year)
    .bind(query.trim.as_deref())
    .bind(query.limit)
    .fetch_all(&state.pool)
    .await?;

    Ok(Json(SearchResponse {
        total: results.len(),
        results,
        query,
    }))
}
