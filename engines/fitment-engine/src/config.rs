use anyhow::Result;
use serde::Deserialize;

#[derive(Debug, Clone, Deserialize)]
pub struct Config {
    pub database_url: String,
    pub port: u16,
    pub nhtsa_api_base: String,
}

impl Config {
    pub fn from_env() -> Result<Self> {
        Ok(Self {
            database_url: std::env::var("DATABASE_URL")?,
            port: std::env::var("FITMENT_ENGINE_PORT")
                .unwrap_or_else(|_| "5001".to_string())
                .parse()?,
            nhtsa_api_base: std::env::var("NHTSA_API_BASE")
                .unwrap_or_else(|_| "https://vpic.nhtsa.dot.gov/api".to_string()),
        })
    }
}
