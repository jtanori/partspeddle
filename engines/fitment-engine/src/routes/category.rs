use axum::{
    extract::{Query, State},
    Json,
};
use pp_errors::AppResult;
use serde::Deserialize;
use uuid::Uuid;

use crate::{models::part::PartCategory, AppState};

#[derive(Debug, Deserialize)]
pub struct CategoryQuery {
    /// Free text matched against both language labels and the slug.
    pub q: Option<String>,
    /// Filter by system (e.g. `engine`, `brakes`).
    pub system: Option<String>,
    /// Return only the direct children of a category.
    pub parent_id: Option<Uuid>,
}

/// `GET /api/v1/categories?q=&system=&parent_id=`
///
/// Both language labels are always returned so a client renders EN or ES
/// without a second call. `q` matches English, Spanish and the slug — that is
/// what makes a bilingual lookup testable with a single request
/// (`?q=Mofle` and `?q=Muffler` return the same row).
pub async fn list_categories(
    State(state): State<AppState>,
    Query(filters): Query<CategoryQuery>,
) -> AppResult<Json<Vec<PartCategory>>> {
    let categories: Vec<PartCategory> = sqlx::query_as(
        r#"
        SELECT id, slug, name_en, name_es, system, parent_id, aliases
        FROM part_categories
        WHERE ($1::text IS NULL
               OR name_en ILIKE $1
               OR name_es ILIKE $1
               OR slug ILIKE $1)
          AND ($2::text IS NULL OR system = $2)
          AND ($3::uuid IS NULL OR parent_id = $3)
        ORDER BY system NULLS LAST, name_en ASC
        "#,
    )
    .bind(filters.q.as_deref().map(|q| format!("%{}%", q.trim())))
    .bind(filters.system.as_deref())
    .bind(filters.parent_id)
    .fetch_all(&state.pool)
    .await?;

    Ok(Json(categories))
}
