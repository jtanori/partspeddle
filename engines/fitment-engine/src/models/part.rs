use serde::{Deserialize, Serialize};
use sqlx::FromRow;
use uuid::Uuid;

/// The part taxonomy row, in both languages.
///
/// Issue #1 replaced the single `name` column with `name_en` / `name_es`.
/// Declaring `name: String` here would decode-fail at runtime with
/// `ColumnNotFound("name")`, so this struct is the one the category route
/// returns rather than a second, divergent projection.
#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct PartCategory {
    pub id: Uuid,
    pub slug: String,
    pub name_en: String,
    pub name_es: String,
    pub system: Option<String>,
    pub parent_id: Option<Uuid>,
    pub aliases: Vec<String>,
}
