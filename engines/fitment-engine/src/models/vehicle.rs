use chrono::DateTime;
use serde::{Deserialize, Serialize};
use sqlx::FromRow;
use uuid::Uuid;

/// A row from the `vehicles` table.
///
/// Mirrors `engines/fitment-engine/migrations/20250101000001_initial_schema.sql`,
/// which is authoritative for this branch (and is mirrored by `model Vehicle`
/// in `packages/db/prisma/schema.prisma`; `make schema-check` enforces that):
///
/// ```sql
/// CREATE TABLE vehicles (
///     id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
///     make       VARCHAR(50)  NOT NULL,
///     model      VARCHAR(100) NOT NULL,
///     year       SMALLINT     NOT NULL,      -- NOT INTEGER
///     trim       VARCHAR(100),
///     ...
///     created_at TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
///     updated_at TIMESTAMPTZ  NOT NULL DEFAULT NOW()
/// );
/// ```
///
/// An earlier revision declared `id: String` and `year: i32`, matching main's
/// Prisma migration instead. That cannot decode this branch's table: SQLx will
/// not turn UUID into `String`. `submodel` is part of the vPIC taxonomy (issue
/// #1) and is declared here; `FromRow` ignores any remaining result columns.
#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct Vehicle {
    pub id: Uuid,
    pub make: String,
    pub model: String,
    pub year: i16,
    pub trim: Option<String>,
    pub submodel: Option<String>,
    pub created_at: DateTime<chrono::Utc>,
}
