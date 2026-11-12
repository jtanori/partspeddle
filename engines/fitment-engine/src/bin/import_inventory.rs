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
    /// Category slug (`engine`, `brakes`, …). `Listing.partCategoryId` is NOT
    /// NULL, so a row without a resolvable category cannot become a listing.
    #[serde(
        default,
        rename = "category",
        alias = "category_slug",
        alias = "part_category"
    )]
    category: Option<String>,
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

    /// Category slug to use for rows whose CSV has no (or an unknown)
    /// `category` value. Without this, such rows are skipped, because
    /// `listings."partCategoryId"` is NOT NULL.
    #[arg(long)]
    default_category: Option<String>,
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
///
/// The returned string is cast to the Postgres `"PartCondition"` type, so it
/// must be an exact enum label. `NEW` and `SALVAGE` are not labels — the enum
/// has `NEW_OEM` and `FOR_PARTS_ONLY` — and casting the wrong one aborts the
/// whole transaction with `invalid input value for enum`.
fn normalize_condition(raw: &str) -> &'static str {
    match raw.trim().to_uppercase().replace([' ', '-'], "_").as_str() {
        "NEW" | "NEW_OEM" => "NEW_OEM",
        "USED_OEM_A" | "A" | "EXCELLENT" => "USED_OEM_A",
        "USED_OEM_B" | "B" | "GOOD" => "USED_OEM_B",
        "USED_OEM_C" | "C" | "FAIR" => "USED_OEM_C",
        "SALVAGE" | "D" | "POOR" | "FOR_PARTS_ONLY" => "FOR_PARTS_ONLY",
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

    // Resolve category slugs once. `listings."partCategoryId"` is NOT NULL, so
    // every inserted row needs a real id — there is no "uncategorised" fallback
    // in the schema.
    let category_rows: Vec<(String, Uuid)> =
        sqlx::query("SELECT id, slug FROM part_categories")
            .fetch_all(&pool)
            .await?
            .into_iter()
            .map(|r| (r.get::<String, _>("slug"), r.get::<Uuid, _>("id")))
            .collect();
    let category_ids: HashMap<String, Uuid> = category_rows.into_iter().collect();

    if category_ids.is_empty() {
        println!(
            "⚠️  part_categories is empty; every listing would be skipped. \
             Run the category seeder (make fitment-seed) first."
        );
    }

    let mut listings_created = 0usize;
    let mut parts_created = 0usize;
    let mut skipped_no_vehicle = 0usize;
    let mut skipped_no_category = 0usize;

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

            let category_slug = row
                .category
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .or(args.default_category.as_deref());

            let Some(category_id) = category_slug
                .and_then(|slug| category_ids.get(&slug.to_lowercase()).copied())
            else {
                skipped_no_category += 1;
                continue;
            };

            let normalized = normalize_part_number(&row.part_no);
            let condition = normalize_condition(&row.condition);

            // Upsert the part keyed on its normalized number. `Listing` has no
            // FK to `oem_parts`, so the returned id is not stored anywhere; the
            // upsert exists to keep the parts catalogue populated.
            let _part_id: Uuid = sqlx::query(
                "INSERT INTO oem_parts (part_number, part_number_normalized, description, manufacturer)
                 VALUES ($1, $2, $3, $4)
                 ON CONFLICT (part_number_normalized) DO UPDATE SET description = EXCLUDED.description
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

            // `oemPartNumber` is text — it takes the raw part number, not the
            // `part_id` UUID. `partCategoryId` is NOT NULL and has no default,
            // so it must be supplied. `updatedAt` has no DB default (Prisma
            // maintains it client-side), hence NOW().
            sqlx::query(
                "INSERT INTO \"Listing\"
                     (id, \"sellerId\", \"vehicleId\", \"partCategoryId\", \"oemPartNumber\",
                      title, description, price, status, condition, \"updatedAt\")
                 VALUES (gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7, 'ACTIVE',
                         $8::\"PartCondition\", NOW())",
            )
            .bind(seller_id)
            .bind(*vehicle_id)
            .bind(category_id)
            .bind(&row.part_no)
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
         skipped (no vehicle): {skipped_no_vehicle}, skipped (no category): {skipped_no_category}, \
         skipped (malformed): {skipped_malformed}"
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
