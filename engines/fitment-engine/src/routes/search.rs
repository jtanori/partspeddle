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
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use sqlx::FromRow;
use uuid::Uuid;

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
/// Types follow this branch's DDL (see `models/vehicle.rs`):
/// `oem_parts.id` / `vehicles.id` are UUID, `vehicles.year` is SMALLINT and
/// `fitment.confidence` is NUMERIC(3,2). Decoding an INTEGER/TEXT/float8 row
/// into these would fail with a "mismatched types" error — the schema this
/// branch declares is the one the query must match.
///
/// `NUMERIC` requires the `rust_decimal` feature on `sqlx` (see the workspace
/// `Cargo.toml`); without it `Decimal` has no `Decode` impl.
#[derive(Debug, Serialize, FromRow)]
pub struct SearchResult {
    pub part_id: Uuid,
    pub part_number: String,
    pub manufacturer: Option<String>,
    pub category_name: Option<String>,
    pub category_name_es: Option<String>,
    pub vehicle_id: Uuid,
    pub make: String,
    pub model: String,
    pub year: i16,
    pub trim: Option<String>,
    pub confidence: Decimal,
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
            pc.name_en as category_name,
            pc.name_es as category_name_es,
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
            -- Bilingual: a category may be addressed by slug, by an English
            -- alias, or by either language label. Matching only slug/aliases
            -- meant ?category=Frenos returned 0 rows even though the row exists.
            ($1::text IS NULL
                OR pc.slug = $1
                OR $1 = ANY(pc.aliases)
                OR pc.name_en ILIKE $1
                OR pc.name_es ILIKE $1)
            AND ($2::text IS NULL OR v.make ILIKE $2)
            AND ($3::text IS NULL OR v.model ILIKE $3)
            AND ($4::int4 IS NULL OR v.year = $4)
            AND ($5::text IS NULL OR v.trim ILIKE $5)
            -- `q` was accepted and echoed back but never reached the SQL.
            AND ($7::text IS NULL
                OR op.part_number ILIKE '%' || $7 || '%'
                OR op.description ILIKE '%' || $7 || '%'
                OR pc.name_en ILIKE '%' || $7 || '%'
                OR pc.name_es ILIKE '%' || $7 || '%')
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
    .bind(query.q.as_deref().map(str::trim).filter(|q| !q.is_empty()))
    .fetch_all(&state.pool)
    .await?;

    Ok(Json(SearchResponse {
        total: results.len(),
        results,
        query,
    }))
}
