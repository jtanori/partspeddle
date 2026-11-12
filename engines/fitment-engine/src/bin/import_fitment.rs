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
//!   IMPORT_START_YEAR    — default: 2000
//!   IMPORT_END_YEAR      — default: current year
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

    tracing::info!("🌱 Step 1/2: Seeding part categories...");
    let category_importer = CategoryImporter::new(pool.clone());
    let cat_stats = category_importer.seed().await?;
    tracing::info!(?cat_stats, "Categories seeded");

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
        tracing::info!(?stats, "NHTSA import complete");
    }

    tracing::info!("✅ All import steps complete");
    Ok(())
}
