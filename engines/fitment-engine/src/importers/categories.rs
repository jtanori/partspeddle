//! Part category taxonomy seeder.
//!
//! Loads the standard taxonomy from a CSV file into part_categories table.

use anyhow::Result;
use sqlx::PgPool;

pub struct CategoryImporter {
    pool: PgPool,
}

#[derive(Debug)]
pub struct CategoryDef {
    pub name: &'static str,
    pub slug: &'static str,
    pub system: &'static str,
    pub parent_slug: Option<&'static str>,
    pub aliases: &'static [&'static str],
}

/// Core taxonomy — starts with top-level categories and most common parts.
/// In production, this expands to 500+ categories imported from CSV.
pub const CORE_CATEGORIES: &[CategoryDef] = &[
    // ─── Systems (top-level) ──────────────────────────
    CategoryDef { name: "Engine", slug: "engine", system: "powertrain", parent_slug: None, aliases: &["motor"] },
    CategoryDef { name: "Transmission", slug: "transmission", system: "powertrain", parent_slug: None, aliases: &["gearbox", "trans"] },
    CategoryDef { name: "Electrical", slug: "electrical", system: "electrical", parent_slug: None, aliases: &["electric"] },
    CategoryDef { name: "Suspension", slug: "suspension", system: "chassis", parent_slug: None, aliases: &[] },
    CategoryDef { name: "Brakes", slug: "brakes", system: "chassis", parent_slug: None, aliases: &["braking"] },
    CategoryDef { name: "Steering", slug: "steering", system: "chassis", parent_slug: None, aliases: &[] },
    CategoryDef { name: "Body & Exterior", slug: "body", system: "body", parent_slug: None, aliases: &["exterior"] },
    CategoryDef { name: "Interior", slug: "interior", system: "body", parent_slug: None, aliases: &[] },
    CategoryDef { name: "HVAC", slug: "hvac", system: "hvac", parent_slug: None, aliases: &["heater", "air conditioning", "ac"] },
    CategoryDef { name: "Cooling", slug: "cooling", system: "powertrain", parent_slug: None, aliases: &[] },
    CategoryDef { name: "Fuel System", slug: "fuel-system", system: "powertrain", parent_slug: None, aliases: &[] },
    CategoryDef { name: "Exhaust", slug: "exhaust", system: "powertrain", parent_slug: None, aliases: &[] },
    CategoryDef { name: "Wheels & Tires", slug: "wheels", system: "chassis", parent_slug: None, aliases: &[] },
    CategoryDef { name: "Lighting", slug: "lighting", system: "electrical", parent_slug: None, aliases: &[] },
    CategoryDef { name: "Safety", slug: "safety", system: "safety", parent_slug: None, aliases: &[] },

    // ─── Electrical subcategories ─────────────────────
    CategoryDef { name: "Alternator", slug: "alternator", system: "electrical", parent_slug: Some("electrical"), aliases: &["generator", "charging unit"] },
    CategoryDef { name: "Starter Motor", slug: "starter", system: "electrical", parent_slug: Some("electrical"), aliases: &["starter", "cranking motor"] },
    CategoryDef { name: "Battery", slug: "battery", system: "electrical", parent_slug: Some("electrical"), aliases: &[] },
    CategoryDef { name: "ECU / ECM", slug: "ecu", system: "electrical", parent_slug: Some("electrical"), aliases: &["ecm", "engine computer", "pcm"] },
    CategoryDef { name: "Wiring Harness", slug: "wiring-harness", system: "electrical", parent_slug: Some("electrical"), aliases: &["harness", "loom"] },
    CategoryDef { name: "Ignition Coil", slug: "ignition-coil", system: "electrical", parent_slug: Some("electrical"), aliases: &["coil pack"] },
    CategoryDef { name: "Sensor", slug: "sensor", system: "electrical", parent_slug: Some("electrical"), aliases: &[] },

    // ─── Engine subcategories ─────────────────────────
    CategoryDef { name: "Engine Assembly", slug: "engine-assembly", system: "powertrain", parent_slug: Some("engine"), aliases: &["long block", "short block", "engine"] },
    CategoryDef { name: "Cylinder Head", slug: "cylinder-head", system: "powertrain", parent_slug: Some("engine"), aliases: &["head"] },
    CategoryDef { name: "Timing Belt", slug: "timing-belt", system: "powertrain", parent_slug: Some("engine"), aliases: &[] },
    CategoryDef { name: "Timing Chain", slug: "timing-chain", system: "powertrain", parent_slug: Some("engine"), aliases: &[] },
    CategoryDef { name: "Oil Pan", slug: "oil-pan", system: "powertrain", parent_slug: Some("engine"), aliases: &[] },
    CategoryDef { name: "Turbocharger", slug: "turbo", system: "powertrain", parent_slug: Some("engine"), aliases: &["turbo"] },

    // ─── Transmission subcategories ───────────────────
    CategoryDef { name: "Transmission Assembly", slug: "transmission-assembly", system: "powertrain", parent_slug: Some("transmission"), aliases: &["gearbox"] },
    CategoryDef { name: "Clutch", slug: "clutch", system: "powertrain", parent_slug: Some("transmission"), aliases: &[] },
    CategoryDef { name: "Flywheel", slug: "flywheel", system: "powertrain", parent_slug: Some("transmission"), aliases: &["flex plate"] },

    // ─── Brake subcategories ──────────────────────────
    CategoryDef { name: "Brake Caliper", slug: "caliper", system: "chassis", parent_slug: Some("brakes"), aliases: &["caliper"] },
    CategoryDef { name: "Brake Rotor", slug: "rotor", system: "chassis", parent_slug: Some("brakes"), aliases: &["disc", "brake disc"] },
    CategoryDef { name: "Brake Master Cylinder", slug: "master-cylinder", system: "chassis", parent_slug: Some("brakes"), aliases: &[] },
    CategoryDef { name: "ABS Module", slug: "abs-module", system: "chassis", parent_slug: Some("brakes"), aliases: &["anti-lock"] },

    // ─── Suspension subcategories ─────────────────────
    CategoryDef { name: "Strut Assembly", slug: "strut", system: "chassis", parent_slug: Some("suspension"), aliases: &[] },
    CategoryDef { name: "Shock Absorber", slug: "shock", system: "chassis", parent_slug: Some("suspension"), aliases: &["shocks"] },
    CategoryDef { name: "Control Arm", slug: "control-arm", system: "chassis", parent_slug: Some("suspension"), aliases: &["a-arm"] },
    CategoryDef { name: "Sway Bar", slug: "sway-bar", system: "chassis", parent_slug: Some("suspension"), aliases: &["anti-roll bar", "stabilizer bar"] },

    // ─── Steering subcategories ───────────────────────
    CategoryDef { name: "Steering Rack", slug: "steering-rack", system: "chassis", parent_slug: Some("steering"), aliases: &["rack and pinion"] },
    CategoryDef { name: "Power Steering Pump", slug: "ps-pump", system: "chassis", parent_slug: Some("steering"), aliases: &["ps pump"] },
    CategoryDef { name: "Tie Rod", slug: "tie-rod", system: "chassis", parent_slug: Some("steering"), aliases: &[] },

    // ─── Body subcategories ───────────────────────────
    CategoryDef { name: "Bumper", slug: "bumper", system: "body", parent_slug: Some("body"), aliases: &[] },
    CategoryDef { name: "Hood", slug: "hood", system: "body", parent_slug: Some("body"), aliases: &["bonnet"] },
    CategoryDef { name: "Door Assembly", slug: "door", system: "body", parent_slug: Some("body"), aliases: &[] },
    CategoryDef { name: "Fender", slug: "fender", system: "body", parent_slug: Some("body"), aliases: &["wing"] },
    CategoryDef { name: "Grille", slug: "grille", system: "body", parent_slug: Some("body"), aliases: &["grill"] },
    CategoryDef { name: "Mirror", slug: "mirror", system: "body", parent_slug: Some("body"), aliases: &["side mirror", "wing mirror"] },

    // ─── Lighting subcategories ───────────────────────
    CategoryDef { name: "Headlight", slug: "headlight", system: "electrical", parent_slug: Some("lighting"), aliases: &["headlamp"] },
    CategoryDef { name: "Tail Light", slug: "tail-light", system: "electrical", parent_slug: Some("lighting"), aliases: &["taillight", "rear light"] },
    CategoryDef { name: "Fog Light", slug: "fog-light", system: "electrical", parent_slug: Some("lighting"), aliases: &[] },

    // ─── HVAC subcategories ───────────────────────────
    CategoryDef { name: "AC Compressor", slug: "ac-compressor", system: "hvac", parent_slug: Some("hvac"), aliases: &["air conditioning compressor"] },
    CategoryDef { name: "Heater Core", slug: "heater-core", system: "hvac", parent_slug: Some("hvac"), aliases: &[] },
    CategoryDef { name: "Blower Motor", slug: "blower-motor", system: "hvac", parent_slug: Some("hvac"), aliases: &["fan motor"] },

    // ─── Cooling subcategories ────────────────────────
    CategoryDef { name: "Radiator", slug: "radiator", system: "powertrain", parent_slug: Some("cooling"), aliases: &[] },
    CategoryDef { name: "Water Pump", slug: "water-pump", system: "powertrain", parent_slug: Some("cooling"), aliases: &[] },
    CategoryDef { name: "Cooling Fan", slug: "cooling-fan", system: "powertrain", parent_slug: Some("cooling"), aliases: &["radiator fan"] },

    // ─── Fuel subcategories ───────────────────────────
    CategoryDef { name: "Fuel Pump", slug: "fuel-pump", system: "powertrain", parent_slug: Some("fuel-system"), aliases: &[] },
    CategoryDef { name: "Fuel Injector", slug: "fuel-injector", system: "powertrain", parent_slug: Some("fuel-system"), aliases: &["injector"] },
    CategoryDef { name: "Fuel Tank", slug: "fuel-tank", system: "powertrain", parent_slug: Some("fuel-system"), aliases: &["gas tank"] },

    // ─── Exhaust subcategories ────────────────────────
    CategoryDef { name: "Muffler", slug: "muffler", system: "powertrain", parent_slug: Some("exhaust"), aliases: &["silencer"] },
    CategoryDef { name: "Exhaust Manifold", slug: "exhaust-manifold", system: "powertrain", parent_slug: Some("exhaust"), aliases: &["header"] },
    // Note: Catalytic converters are prohibited for used sale across borders
];

impl CategoryImporter {
    pub fn new(pool: PgPool) -> Self {
        Self { pool }
    }

    pub async fn seed(&self) -> Result<SeedStats> {
        let mut stats = SeedStats::default();

        // Two-pass: first insert parents, then children
        for cat in CORE_CATEGORIES.iter().filter(|c| c.parent_slug.is_none()) {
            self.insert_category(cat, None).await?;
            stats.inserted += 1;
        }

        for cat in CORE_CATEGORIES.iter().filter(|c| c.parent_slug.is_some()) {
            let parent_id = self.find_by_slug(cat.parent_slug.unwrap()).await?;
            self.insert_category(cat, parent_id).await?;
            stats.inserted += 1;
        }

        tracing::info!(?stats, "Category seed complete");
        Ok(stats)
    }

    async fn insert_category(
        &self,
        cat: &CategoryDef,
        parent_id: Option<uuid::Uuid>,
    ) -> Result<()> {
        sqlx::query(
            r#"
            INSERT INTO part_categories (name, slug, system, parent_id, aliases)
            VALUES ($1, $2, $3, $4, $5)
            ON CONFLICT (slug) DO UPDATE SET
                name = EXCLUDED.name,
                system = EXCLUDED.system,
                parent_id = EXCLUDED.parent_id,
                aliases = EXCLUDED.aliases
            "#,
        )
        .bind(cat.name)
        .bind(cat.slug)
        .bind(cat.system)
        .bind(parent_id)
        .bind(cat.aliases.iter().map(|s| s.to_string()).collect::<Vec<_>>())
        .execute(&self.pool)
        .await?;

        Ok(())
    }

    async fn find_by_slug(&self, slug: &str) -> Result<Option<uuid::Uuid>> {
        let row: Option<(uuid::Uuid,)> = sqlx::query_as(
            "SELECT id FROM part_categories WHERE slug = $1"
        )
        .bind(slug)
        .fetch_optional(&self.pool)
        .await?;

        Ok(row.map(|r| r.0))
    }
}

#[derive(Debug, Default)]
pub struct SeedStats {
    pub inserted: u64,
    pub updated: u64,
}
