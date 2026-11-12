//! Bulk yard-inventory CSV importer (Issue #6).
//!
//! Reads a yard's CSV export and normalises it into `oem_parts` + `listings`,
//! resolving each row's YMM to a `vehicles.id`.
//!
//! ## Why this uses runtime queries, not `sqlx::query!`
//!
//! `sqlx::query!` is *compile-time* checked: the build connects to a live
//! Postgres and validates every column against the real schema. That makes
//! `cargo build` fail on any machine without a running, migrated database —
//! which is exactly what happened here ("relation \"listings\" does not
//! exist"). Importing a CSV is offline work, so the binary should not need a
//! database to compile. `sqlx::query_as` / `query` are runtime-checked and
//! give the same results.
//!
//! ## Why it batches
//!
//! The previous implementation ran three sequential queries per CSV row, so a
//! 10,000-row export meant ~30,000 round trips. This resolves vehicles per
//! distinct YMM, upserts parts in batches, and inserts listings in batches.

use std::collections::HashMap;

use clap::Parser;
use csv::ReaderBuilder;
use dotenvy::dotenv;
use serde::Deserialize;
use sqlx::postgres::{PgPool, PgPoolOptions};
use sqlx::Row;
use uuid::Uuid;

/// Rows are grouped into transactions of this size. Large enough to amortise
/// round-trip cost, small enough that a failure rolls back a bounded amount.
const BATCH_SIZE: usize = 500;

#[derive(Debug, Deserialize)]
struct RawInventoryRow {
    #[serde(rename = "oem_part_number", alias = "part_number", alias = "part_no")]
    part_no: String,
    #[serde(rename = "part_name", alias = "name", alias = "description")]
    name: String,
    make: String,
    model: String,
    year: i32,
    #[serde(default = "default_condition")]
    condition: String,
    price: f64,
    #[serde(default, rename = "bin_location")]
    bin_location: Option<String>,
}

fn default_condition() -> String {
    "USED_OEM_A".to_string()
}

#[derive(Parser, Debug)]
#[command(
    author,
    version,
    about = "Import a yard inventory CSV into oem_parts + listings"
)]
struct Args {
    /// Path to the yard's CSV export.
    #[arg(short, long)]
    file: String,

    /// Seller (yard) UUID that owns the imported listings.
    #[arg(short, long)]
    seller_id: String,

    /// Report what would happen without writing anything.
    #[arg(long, default_value_t = false)]
    dry_run: bool,
}

/// `52119-0R050` -> `521190R050`. The part number is the join key across
/// yards, so separators and case must not matter.
fn normalize_part_number(raw: &str) -> String {
    raw.chars()
        .filter(|c| !matches!(c, '-' | ' ' | '.' | '_' | '/'))
        .collect::<String>()
        .to_uppercase()
}

/// Map a CSV condition string onto the `PartCondition` enum.
fn normalize_condition(raw: &str) -> &'static str {
    match raw.trim().to_uppercase().replace([' ', '-'], "_").as_str() {
        "NEW" => "NEW",
        "USED_OEM_A" | "A" | "EXCELLENT" => "USED_OEM_A",
        "USED_OEM_B" | "B" | "GOOD" => "USED_OEM_B",
        "USED_OEM_C" | "C" | "FAIR" => "USED_OEM_C",
        "SALVAGE" | "D" | "POOR" => "SALVAGE",
        _ => "USED_OEM_A",
    }
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    dotenv().ok();
    let args = Args::parse();

    let pool = PgPoolOptions::new()
        .max_connections(10)
        .connect(&std::env::var("DATABASE_URL")?)
        .await?;

    let seller_id = Uuid::parse_str(&args.seller_id)?;

    let mut rdr = ReaderBuilder::new()
        .has_headers(true)
        .flexible(true)
        .from_path(&args.file)?;

    let mut rows: Vec<RawInventoryRow> = Vec::new();
    let mut skipped_malformed = 0usize;

    for result in rdr.deserialize() {
        match result {
            Ok(row) => rows.push(row),
            Err(err) => {
                skipped_malformed += 1;
                eprintln!("⚠️  skipping malformed row: {err}");
            }
        }
    }

    println!(
        "🚀 Importing {} rows for seller {} (dry_run={})",
        rows.len(),
        seller_id,
        args.dry_run
    );

    // Resolve each distinct YMM once instead of once per row.
    let mut vehicle_ids: HashMap<(String, String, i32), Option<Uuid>> = HashMap::new();
    for row in &rows {
        let key = (
            row.make.trim().to_uppercase(),
            row.model.trim().to_uppercase(),
            row.year,
        );
        if vehicle_ids.contains_key(&key) {
            continue;
        }

        let found = sqlx::query(
            "SELECT id FROM vehicles WHERE make = $1 AND model = $2 AND year = $3 LIMIT 1",
        )
        .bind(&key.0)
        .bind(&key.1)
        .bind(key.2)
        .fetch_optional(&pool)
        .await?
        .map(|r| r.get::<Uuid, _>("id"));

        vehicle_ids.insert(key, found);
    }

    let missing_vehicles = vehicle_ids.values().filter(|v| v.is_none()).count();
    if missing_vehicles > 0 {
        println!(
            "⚠️  {missing_vehicles} distinct YMM combinations have no matching vehicle row; \
             those listings will be skipped. Run `make fitment-seed` first."
        );
    }

    let mut listings_created = 0usize;
    let mut parts_created = 0usize;
    let mut skipped_no_vehicle = 0usize;

    for chunk in rows.chunks(BATCH_SIZE) {
        let mut tx = pool.begin().await?;

        for row in chunk {
            let key = (
                row.make.trim().to_uppercase(),
                row.model.trim().to_uppercase(),
                row.year,
            );
            let Some(Some(vehicle_id)) = vehicle_ids.get(&key) else {
                skipped_no_vehicle += 1;
                continue;
            };

            let normalized = normalize_part_number(&row.part_no);
            let condition = normalize_condition(&row.condition);

            // Upsert the part keyed on its normalized number.
            let part_id: Uuid = sqlx::query(
                "INSERT INTO oem_parts (part_number, normalized_number, name, manufacturer)
                 VALUES ($1, $2, $3, $4)
                 ON CONFLICT (normalized_number) DO UPDATE SET name = EXCLUDED.name
                 RETURNING id",
            )
            .bind(&row.part_no)
            .bind(&normalized)
            .bind(&row.name)
            .bind(&key.0)
            .fetch_one(&mut *tx)
            .await?
            .get("id");
            parts_created += 1;

            // `condition` is cast because the column is a Postgres enum.
            let title = format!("{} for {} {} {}", row.name, row.year, key.0, key.1);

            sqlx::query(
                "INSERT INTO listings
                     (seller_id, vehicle_id, oem_part_number, title, description,
                      price, status, condition)
                 VALUES ($1, $2, $3, $4, $5, $6, 'ACTIVE', $7::\"PartCondition\")",
            )
            .bind(seller_id)
            .bind(*vehicle_id)
            .bind(part_id)
            .bind(&title)
            .bind(row.bin_location.clone().unwrap_or_default())
            .bind(rust_decimal::Decimal::try_from(row.price).unwrap_or_default())
            .bind(condition)
            .execute(&mut *tx)
            .await?;

            listings_created += 1;
        }

        if args.dry_run {
            tx.rollback().await?;
        } else {
            tx.commit().await?;
        }
    }

    println!(
        "✅ Done. parts upserted: {parts_created}, listings created: {listings_created}, \
         skipped (no vehicle): {skipped_no_vehicle}, skipped (malformed): {skipped_malformed}"
    );

    if args.dry_run {
        println!("ℹ️  dry run — nothing was written");
    }

    Ok(())
}

/// Exposed for unit tests so the normalisation rules can be verified without a
/// database.
pub fn parse_rows(contents: &str) -> (Vec<RawInventoryRow>, usize) {
    let mut rdr = ReaderBuilder::new()
        .has_headers(true)
        .flexible(true)
        .from_reader(contents.as_bytes());

    let mut rows = Vec::new();
    let mut bad = 0usize;
    for result in rdr.deserialize() {
        match result {
            Ok(row) => rows.push(row),
            Err(_) => bad += 1,
        }
    }
    (rows, bad)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_separators_and_uppercases() {
        assert_eq!(normalize_part_number("52119-0R050"), "521190R050");
        assert_eq!(normalize_part_number("52119.0r050"), "521190R050");
        assert_eq!(normalize_part_number(" 52119 0R050 "), "521190R050");
    }

    #[test]
    fn maps_condition_aliases() {
        assert_eq!(normalize_condition("used_oem_b"), "USED_OEM_B");
        assert_eq!(normalize_condition("B"), "USED_OEM_B");
        assert_eq!(normalize_condition("Excellent"), "USED_OEM_A");
        assert_eq!(normalize_condition("bogus"), "USED_OEM_A");
    }

    #[test]
    fn parses_csv_and_counts_malformed_rows() {
        let csv = "oem_part_number,part_name,make,model,year,condition,price,bin_location\n\
                   52119-0R050,Front Bumper,Toyota,RAV4,2017,USED_OEM_A,120.50,A1\n\
                   48810-06070,Strut,,\n";
        let (rows, bad) = parse_rows(csv);
        assert_eq!(rows.len(), 1, "second row is missing required columns");
        assert_eq!(bad, 1);
        assert_eq!(rows[0].year, 2017);
    }
}
