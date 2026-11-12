use axum::{extract::State, Json};
use pp_errors::AppResult;
use serde::Serialize;
use sqlx::FromRow;
use uuid::Uuid;

use crate::AppState;

/// A part category with both language labels.
///
/// Issue #1 requires an explicitly bilingual (EN/ES) taxonomy rather than a
/// single `name` column, so both labels are always returned and clients pick.
#[derive(Debug, Serialize, FromRow)]
pub struct CategoryRow {
    pub id: Uuid,
    pub slug: String,
    pub name_en: String,
    pub name_es: String,
    pub system: Option<String>,
    pub parent_id: Option<Uuid>,
}

/// `GET /api/v1/categories`
///
/// Ordered by system then English label so the taxonomy renders stably.
pub async fn list_categories(State(state): State<AppState>) -> AppResult<Json<Vec<CategoryRow>>> {
    let categories: Vec<CategoryRow> = sqlx::query_as(
        r#"
        SELECT id, slug, name_en, name_es, system, parent_id
        FROM part_categories
        ORDER BY system NULLS LAST, name_en ASC
        "#,
    )
    .fetch_all(&state.pool)
    .await?;

    Ok(Json(categories))
}
