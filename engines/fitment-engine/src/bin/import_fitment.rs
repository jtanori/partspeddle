//! Fitment data import orchestrator.
//!
//! Pipeline:
//!   1. Seed part category taxonomy (idempotent)
//!   2. Import NHTSA vehicle data (makes/models/years)
//!   3. Report statistics
//!
//! Usage:
//!   cargo run --bin import-fitment --release
//!   
//! Environment:
//!   DATABASE_URL         — Postgres connection
//!   IMPORT_START_YEAR    — default: 1990
//!   IMPORT_END_YEAR      — default: 2026
//!   SKIP_NHTSA           — if "1", skips NHTSA import (for testing seed only)

use anyhow::Result;

// Reference the crate's modules directly
#[path = "../importers/mod.rs"]
mod importers;

use importers::{categories::CategoryImporter, nhtsa::NhtsaImporter};

#[tokio::main]
async fn main() -> Result<()> {
    dotenvy::dotenv().ok();
    pp_telemetry::init("import-fitment")?;

    let database_url = std::env::var("DATABASE_URL")?;
    let pool = pp_db::create_pool(&database_url).await?;

    // Migrate before seeding. The seeder upserts bare YMM rows with
    // `ON CONFLICT (make, model, year) WHERE trim IS NULL AND engine_code IS NULL`,
    // which requires the partial unique index `uq_vehicles_ymm_no_variant`.
    // Prisma cannot express a partial index, so a database created by
    // `make setup` does not have it and the very first vehicle INSERT fails with
    // "there is no unique or exclusion constraint matching the ON CONFLICT
    // specification". Running the migration here guarantees it exists. The DDL
    // is idempotent, so this is safe on a Prisma-created schema too.
    sqlx::migrate!("./migrations").run(&pool).await?;
    tracing::info!("Schema migrations applied");

    tracing::info!("🌱 Step 1/2: Seeding part categories...");
    let category_importer = CategoryImporter::new(pool.clone());
    let cat_stats = category_importer.seed().await?;
    // Fields logged individually: `?cat_stats` does not count as reading them,
    // which is what `clippy -D warnings` (dead_code) flagged.
    tracing::info!(
        inserted = cat_stats.inserted,
        updated = cat_stats.updated,
        "Categories seeded"
    );

    let skip_nhtsa = std::env::var("SKIP_NHTSA").unwrap_or_default() == "1";
    if skip_nhtsa {
        tracing::info!("⏭️  Skipping NHTSA import (SKIP_NHTSA=1)");
    } else {
        tracing::info!("🚗 Step 2/2: Importing NHTSA vehicle data...");
        // Issue #1 baseline: makes, models and years 1990–2026. The old default
        // started at 2000, so 1990–1999 never had any vehicles to fit against.
        let start_year: i16 = std::env::var("IMPORT_START_YEAR")
            .ok()
            .and_then(|s| s.parse().ok())
            .unwrap_or(1990);
        let end_year: i16 = std::env::var("IMPORT_END_YEAR")
            .ok()
            .and_then(|s| s.parse().ok())
            .unwrap_or(2026);

        let nhtsa = NhtsaImporter::new(pool.clone());
        let stats = nhtsa.import_all(start_year, end_year).await?;
        tracing::info!(
            vehicles_processed = stats.vehicles_processed,
            vehicles_inserted = stats.vehicles_inserted,
            vehicles_skipped = stats.vehicles_skipped,
            errors = stats.errors,
            "NHTSA import complete"
        );
    }

    tracing::info!("✅ All import steps complete");
    Ok(())
}
