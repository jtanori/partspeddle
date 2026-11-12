use anyhow::Result;
use serde::Deserialize;

#[derive(Debug, Clone, Deserialize)]
pub struct Config {
    pub database_url: String,
    pub port: u16,
}

impl Config {
    pub fn from_env() -> Result<Self> {
        Ok(Self {
            database_url: std::env::var("DATABASE_URL")?,
            port: std::env::var("FITMENT_ENGINE_PORT")
                .unwrap_or_else(|_| "5001".to_string())
                .parse()?,
        })
    }
}
