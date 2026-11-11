use clap::Parser;
use csv::ReaderBuilder;
use sqlx::postgres::PgPoolOptions;
use std::env;
use partspeddle_db::queries; // Assuming shared DB package
use serde::Deserialize;
use uuid::Uuid;

#[derive(Debug, Deserialize)]
struct RawInventoryRow {
    #[serde(rename = "oem_part_number")]
    part_no: String,
    #[serde(rename = "part_name")]
    name: String,
    make: String,
    model: String,
    year: i32,
    condition: String,
    price: f64,
    bin_location: Option<String>,
}

#[derive(Parser, Debug)]
#[command(author, version, about, long_about = None)]
struct Args {
    #[arg(short, long)]
    file: String,
    #[arg(short, long)]
    seller_id: String,
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    dotenvy::dotenv().ok();
    let args = Args::parse();
    let database_url = env::var("DATABASE_URL")?;
    let pool = PgPoolOptions::new()
        .max_connections(20)
        .connect(&database_url)
        .await?;

    let seller_id = Uuid::parse_str(&args.seller_id)?;
    let mut rdr = ReaderBuilder::new()
        .has_headers(true)
        .from_path(&args.file)?;

    println!("🚀 Starting import for Seller: {}", seller_id);

    for result in rdr.deserialize() {
        let record: RawInventoryRow = result?;
        
        // 1. Normalize Part Number (Key for Fitment)
        let normalized_part = record.part_no.replace(&['-', ' ', '.', '_'][..], "").to_uppercase();

        // 2. Find or Create Vehicle ID
        // Note: In production, we'd cache these IDs in a HashMap to avoid DB hits
        let vehicle = sqlx::query!(
            "SELECT id FROM vehicles WHERE make = $1 AND model = $2 AND year = $3 LIMIT 1",
            record.make.to_uppercase(),
            record.model.to_uppercase(),
            record.year
        )
        .fetch_optional(&pool)
        .await?;

        if let Some(v) = vehicle {
            // 3. Upsert into oem_parts
            let oem_part = sqlx::query!(
                "INSERT INTO oem_parts (part_number, normalized_number, name, manufacturer)
                 VALUES ($1, $2, $3, $4)
                 ON CONFLICT (normalized_number) DO UPDATE SET name = EXCLUDED.name
                 RETURNING id",
                record.part_no,
                normalized_part,
                record.name,
                record.make
            )
            .fetch_one(&pool)
            .await?;

            // 4. Create the Listing
            sqlx::query!(
                "INSERT INTO listings (seller_id, vehicle_id, oem_part_number, title, price, status, condition)
                 VALUES ($1, $2, $3, $4, $5, 'ACTIVE', 'USED_OEM_A')",
                seller_id,
                v.id,
                record.part_no,
                format!("{} for {} {} {}", record.name, record.year, record.make, record.model),
                record.price as f64
            )
            .execute(&pool)
            .await?;
        } else {
            println!("⚠️ Vehicle not found: {} {} {}", record.year, record.make, record.model);
        }
    }

    println!("✅ Import complete.");
    Ok(())
}
