use chrono::{DateTime, Utc};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use sqlx::FromRow;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct Fitment {
    pub id: Uuid,
    pub oem_part_id: Uuid,
    pub vehicle_id: Uuid,
    pub position: Option<String>,
    pub quantity_needed: i16,
    pub notes: Option<String>,
    pub source: String,
    pub confidence: Decimal,
    pub verified_at: Option<DateTime<Utc>>,
    pub verified_by: Option<Uuid>,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct Interchange {
    pub id: Uuid,
    pub part_a_id: Uuid,
    pub part_b_id: Uuid,
    pub interchange_type: String,
    pub source: String,
    pub confidence: Decimal,
    pub created_at: DateTime<Utc>,
}
