use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::FromRow;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct OemPart {
    pub id: Uuid,
    pub part_number: String,
    pub part_number_normalized: String,
    pub manufacturer: Option<String>,
    pub category_id: Option<Uuid>,
    pub description: Option<String>,
    pub specifications: Option<serde_json::Value>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct PartCategory {
    pub id: Uuid,
    pub name: String,
    pub parent_id: Option<Uuid>,
    pub slug: String,
    pub system: Option<String>,
    pub aliases: Vec<String>,
}
