use chrono::DateTime;
use serde::{Deserialize, Serialize};
use sqlx::FromRow;

/// A row from the `vehicles` table.
///
/// Mirrors `model Vehicle` in `packages/db/prisma/schema.prisma` and
/// `migrations/.../add_fitment_tables`, which is authoritative:
///
/// ```sql
/// CREATE TABLE "vehicles" (
///     "id"         TEXT NOT NULL,          -- NOT uuid
///     "make"       TEXT NOT NULL,
///     "model"      TEXT NOT NULL,
///     "year"       INTEGER NOT NULL,       -- NOT smallint
///     "trim"       TEXT,
///     "submodel"   TEXT,
///     "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
/// );
/// ```
///
/// The previous definition declared `id: Uuid`, `year: i16`, and eight
/// additional columns (`engine_code`, `engine_displacement`, …) that do not
/// exist in the table. `engine_displacement: Option<Decimal>` was the direct
/// cause of the build failure:
///
///     the trait bound `Decimal: sqlx::Decode<'_, Postgres>` is not satisfied
///
/// `SELECT *` returns TEXT for `id` and INTEGER for `year`, so decoding into
/// `Uuid`/`i16`/`Decimal` could never succeed. SQLx 0.7 only decodes
/// `rust_decimal::Decimal` when the `rust_decimal` feature is enabled on the
/// `sqlx` crate — but the right fix is to match the real column types rather
/// than enable a feature for a column that is not there.
#[derive(Debug, Clone, Serialize, Deserialize, FromRow)]
pub struct Vehicle {
    pub id: String,
    pub make: String,
    pub model: String,
    pub year: i32,
    pub trim: Option<String>,
    pub submodel: Option<String>,
    pub created_at: DateTime<chrono::Utc>,
}
