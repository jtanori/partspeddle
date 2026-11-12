//! NHTSA vPIC API client for vehicle data import.
//!
//! API docs: https://vpic.nhtsa.dot.gov/api/
//! - No authentication required
//! - Rate limit: generous but we self-limit to be polite
//! - Returns ~15,000 vehicle configurations

use anyhow::{Context, Result};
use serde::Deserialize;
use sqlx::PgPool;
use std::time::Duration;
use tokio::time::sleep;

const NHTSA_BASE: &str = "https://vpic.nhtsa.dot.gov/api";
const RATE_LIMIT_MS: u64 = 100; // 10 req/sec max

#[derive(Debug, Deserialize)]
struct NhtsaResponse<T> {
    #[serde(rename = "Count")]
    _count: i32,
    #[serde(rename = "Results")]
    results: Vec<T>,
}

#[derive(Debug, Deserialize, Clone)]
pub struct NhtsaMake {
    #[serde(rename = "Make_ID")]
    pub make_id: i32,
    #[serde(rename = "Make_Name")]
    pub make_name: String,
}

#[derive(Debug, Deserialize, Clone)]
pub struct NhtsaModel {
    #[serde(rename = "Model_ID")]
    pub model_id: i32,
    #[serde(rename = "Model_Name")]
    pub model_name: String,
    #[serde(rename = "Make_ID")]
    pub make_id: i32,
    #[serde(rename = "Make_Name")]
    pub make_name: String,
}

pub struct NhtsaImporter {
    client: reqwest::Client,
    pool: PgPool,
}

impl NhtsaImporter {
    pub fn new(pool: PgPool) -> Self {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(30))
            .user_agent("PartsPeddle-Importer/0.1")
            .build()
            .expect("Failed to build HTTP client");

        Self { client, pool }
    }

    /// Imports all makes, models, and year combinations.
    /// This is the primary entry point for bulk vehicle data import.
    pub async fn import_all(&self, start_year: i16, end_year: i16) -> Result<ImportStats> {
        tracing::info!(
            start_year,
            end_year,
            "Starting NHTSA vehicle import"
        );

        let mut stats = ImportStats::default();

        // 1. Fetch all makes
        let makes = self.fetch_all_makes().await?;
        tracing::info!(count = makes.len(), "Fetched makes");

        // 2. For each year, fetch makes+models (NHTSA groups by year)
        for year in start_year..=end_year {
            tracing::info!(year, "Processing year");
            match self.import_year(year, &mut stats).await {
                Ok(_) => {}
                Err(e) => {
                    tracing::error!(year, error = %e, "Failed to import year");
                    stats.errors += 1;
                }
            }
        }

        tracing::info!(?stats, "Import complete");
        Ok(stats)
    }

    pub async fn fetch_all_makes(&self) -> Result<Vec<NhtsaMake>> {
        let url = format!("{}/vehicles/GetAllMakes?format=json", NHTSA_BASE);
        let response: NhtsaResponse<NhtsaMake> = self
            .client
            .get(&url)
            .send()
            .await
            .context("Failed to fetch makes")?
            .json()
            .await
            .context("Failed to parse makes response")?;

        sleep(Duration::from_millis(RATE_LIMIT_MS)).await;
        Ok(response.results)
    }

    pub async fn fetch_models_for_make_year(
        &self,
        make: &str,
        year: i16,
    ) -> Result<Vec<NhtsaModel>> {
        let url = format!(
            "{}/vehicles/GetModelsForMakeYear/make/{}/modelyear/{}?format=json",
            NHTSA_BASE, make, year
        );

        let response: NhtsaResponse<NhtsaModel> = self
            .client
            .get(&url)
            .send()
            .await
            .context("Failed to fetch models")?
            .json()
            .await
            .context("Failed to parse models response")?;

        sleep(Duration::from_millis(RATE_LIMIT_MS)).await;
        Ok(response.results)
    }

    async fn import_year(&self, year: i16, stats: &mut ImportStats) -> Result<()> {
        // Focus on top makes first — expand to full list in production
        let target_makes = [
            "HONDA", "TOYOTA", "NISSAN", "FORD", "CHEVROLET",
            "VOLKSWAGEN", "HYUNDAI", "KIA", "MAZDA", "SUBARU",
            "BMW", "MERCEDES-BENZ", "AUDI", "LEXUS", "ACURA",
            "INFINITI", "DODGE", "JEEP", "CHRYSLER", "RAM",
            "GMC", "CADILLAC", "BUICK", "LINCOLN", "MITSUBISHI",
        ];

        for make in target_makes {
            match self.fetch_models_for_make_year(make, year).await {
                Ok(models) => {
                    for model in models {
                        self.upsert_vehicle(&model.make_name, &model.model_name, year)
                            .await?;
                        stats.vehicles_processed += 1;
                    }
                }
                Err(e) => {
                    tracing::warn!(make, year, error = %e, "Failed to fetch models");
                    stats.errors += 1;
                }
            }
        }

        Ok(())
    }

    async fn upsert_vehicle(&self, make: &str, model: &str, year: i16) -> Result<()> {
        sqlx::query(
            r#"
            INSERT INTO vehicles (make, model, year, region)
            VALUES ($1, $2, $3, 'USDM')
            ON CONFLICT (make, model, year)
                WHERE trim IS NULL AND engine_code IS NULL
                DO NOTHING
            "#,
        )
        .bind(make.trim())
        .bind(model.trim())
        .bind(year)
        .execute(&self.pool)
        .await
        .context("Failed to upsert vehicle")?;

        Ok(())
    }
}

#[derive(Debug, Default)]
pub struct ImportStats {
    pub vehicles_processed: u64,
    pub vehicles_inserted: u64,
    pub vehicles_skipped: u64,
    pub errors: u64,
}
