use chrono::{DateTime, Utc};
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use sqlx::FromRow;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct Vehicle {
    pub id: Uuid,
    pub make: String,
    pub model: String,
    pub year: i16,
    pub trim: Option<String>,
    pub engine_code: Option<String>,
    pub engine_displacement: Option<Decimal>,
    pub engine_cylinders: Option<i16>,
    pub transmission_type: Option<String>,
    pub drive_type: Option<String>,
    pub body_style: Option<String>,
    pub region: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}
