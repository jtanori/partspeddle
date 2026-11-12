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
    /// Canonical English label.
    pub name_en: &'static str,
    /// Spanish label. Required: a category may never be seeded half-translated.
    pub name_es: &'static str,
    pub slug: &'static str,
    pub system: &'static str,
    pub parent_slug: Option<&'static str>,
    pub aliases: &'static [&'static str],
}

/// Core taxonomy — starts with top-level categories and most common parts.
/// In production, this expands to 500+ categories imported from CSV.
pub const CORE_CATEGORIES: &[CategoryDef] = &[
    // ─── Systems (top-level) ──────────────────────────
    CategoryDef { name_en: "Engine", name_es: "Motor", slug: "engine", system: "powertrain", parent_slug: None, aliases: &["motor"] },
    CategoryDef { name_en: "Transmission", name_es: "Transmisión", slug: "transmission", system: "powertrain", parent_slug: None, aliases: &["gearbox", "trans"] },
    CategoryDef { name_en: "Electrical", name_es: "Eléctrico", slug: "electrical", system: "electrical", parent_slug: None, aliases: &["electric"] },
    CategoryDef { name_en: "Suspension", name_es: "Suspensión", slug: "suspension", system: "chassis", parent_slug: None, aliases: &[] },
    CategoryDef { name_en: "Brakes", name_es: "Frenos", slug: "brakes", system: "chassis", parent_slug: None, aliases: &["braking"] },
    CategoryDef { name_en: "Steering", name_es: "Dirección", slug: "steering", system: "chassis", parent_slug: None, aliases: &[] },
    CategoryDef { name_en: "Body & Exterior", name_es: "Carrocería y Exterior", slug: "body", system: "body", parent_slug: None, aliases: &["exterior"] },
    CategoryDef { name_en: "Interior", name_es: "Interior", slug: "interior", system: "body", parent_slug: None, aliases: &[] },
    CategoryDef { name_en: "HVAC", name_es: "Climatización", slug: "hvac", system: "hvac", parent_slug: None, aliases: &["heater", "air conditioning", "ac"] },
    CategoryDef { name_en: "Cooling", name_es: "Enfriamiento", slug: "cooling", system: "powertrain", parent_slug: None, aliases: &[] },
    CategoryDef { name_en: "Fuel System", name_es: "Sistema de Combustible", slug: "fuel-system", system: "powertrain", parent_slug: None, aliases: &[] },
    CategoryDef { name_en: "Exhaust", name_es: "Escape", slug: "exhaust", system: "powertrain", parent_slug: None, aliases: &[] },
    CategoryDef { name_en: "Wheels & Tires", name_es: "Rines y Llantas", slug: "wheels", system: "chassis", parent_slug: None, aliases: &[] },
    CategoryDef { name_en: "Lighting", name_es: "Iluminación", slug: "lighting", system: "electrical", parent_slug: None, aliases: &[] },
    CategoryDef { name_en: "Safety", name_es: "Seguridad", slug: "safety", system: "safety", parent_slug: None, aliases: &[] },

    // ─── Electrical subcategories ─────────────────────
    CategoryDef { name_en: "Alternator", name_es: "Alternador", slug: "alternator", system: "electrical", parent_slug: Some("electrical"), aliases: &["generator", "charging unit"] },
    CategoryDef { name_en: "Starter Motor", name_es: "Marcha", slug: "starter", system: "electrical", parent_slug: Some("electrical"), aliases: &["starter", "cranking motor"] },
    CategoryDef { name_en: "Battery", name_es: "Batería", slug: "battery", system: "electrical", parent_slug: Some("electrical"), aliases: &[] },
    CategoryDef { name_en: "ECU / ECM", name_es: "ECU / ECM", slug: "ecu", system: "electrical", parent_slug: Some("electrical"), aliases: &["ecm", "engine computer", "pcm"] },
    CategoryDef { name_en: "Wiring Harness", name_es: "Arnés de Cableado", slug: "wiring-harness", system: "electrical", parent_slug: Some("electrical"), aliases: &["harness", "loom"] },
    CategoryDef { name_en: "Ignition Coil", name_es: "Bobina de Encendido", slug: "ignition-coil", system: "electrical", parent_slug: Some("electrical"), aliases: &["coil pack"] },
    CategoryDef { name_en: "Sensor", name_es: "Sensor", slug: "sensor", system: "electrical", parent_slug: Some("electrical"), aliases: &[] },

    // ─── Engine subcategories ─────────────────────────
    CategoryDef { name_en: "Engine Assembly", name_es: "Ensamble de Motor", slug: "engine-assembly", system: "powertrain", parent_slug: Some("engine"), aliases: &["long block", "short block", "engine"] },
    CategoryDef { name_en: "Cylinder Head", name_es: "Culata", slug: "cylinder-head", system: "powertrain", parent_slug: Some("engine"), aliases: &["head"] },
    CategoryDef { name_en: "Timing Belt", name_es: "Banda de Distribución", slug: "timing-belt", system: "powertrain", parent_slug: Some("engine"), aliases: &[] },
    CategoryDef { name_en: "Timing Chain", name_es: "Cadena de Distribución", slug: "timing-chain", system: "powertrain", parent_slug: Some("engine"), aliases: &[] },
    CategoryDef { name_en: "Oil Pan", name_es: "Cárter de Aceite", slug: "oil-pan", system: "powertrain", parent_slug: Some("engine"), aliases: &[] },
    CategoryDef { name_en: "Turbocharger", name_es: "Turbocargador", slug: "turbo", system: "powertrain", parent_slug: Some("engine"), aliases: &["turbo"] },

    // ─── Transmission subcategories ───────────────────
    CategoryDef { name_en: "Transmission Assembly", name_es: "Ensamble de Transmisión", slug: "transmission-assembly", system: "powertrain", parent_slug: Some("transmission"), aliases: &["gearbox"] },
    CategoryDef { name_en: "Clutch", name_es: "Embrague", slug: "clutch", system: "powertrain", parent_slug: Some("transmission"), aliases: &[] },
    CategoryDef { name_en: "Flywheel", name_es: "Volante de Inercia", slug: "flywheel", system: "powertrain", parent_slug: Some("transmission"), aliases: &["flex plate"] },

    // ─── Brake subcategories ──────────────────────────
    CategoryDef { name_en: "Brake Caliper", name_es: "Caliper de Freno", slug: "caliper", system: "chassis", parent_slug: Some("brakes"), aliases: &["caliper"] },
    CategoryDef { name_en: "Brake Rotor", name_es: "Disco de Freno", slug: "rotor", system: "chassis", parent_slug: Some("brakes"), aliases: &["disc", "brake disc"] },
    CategoryDef { name_en: "Brake Master Cylinder", name_es: "Cilindro Maestro de Freno", slug: "master-cylinder", system: "chassis", parent_slug: Some("brakes"), aliases: &[] },
    CategoryDef { name_en: "ABS Module", name_es: "Módulo ABS", slug: "abs-module", system: "chassis", parent_slug: Some("brakes"), aliases: &["anti-lock"] },

    // ─── Suspension subcategories ─────────────────────
    CategoryDef { name_en: "Strut Assembly", name_es: "Amortiguador Tipo Strut", slug: "strut", system: "chassis", parent_slug: Some("suspension"), aliases: &[] },
    CategoryDef { name_en: "Shock Absorber", name_es: "Amortiguador", slug: "shock", system: "chassis", parent_slug: Some("suspension"), aliases: &["shocks"] },
    CategoryDef { name_en: "Control Arm", name_es: "Brazo de Control", slug: "control-arm", system: "chassis", parent_slug: Some("suspension"), aliases: &["a-arm"] },
    CategoryDef { name_en: "Sway Bar", name_es: "Barra Estabilizadora", slug: "sway-bar", system: "chassis", parent_slug: Some("suspension"), aliases: &["anti-roll bar", "stabilizer bar"] },

    // ─── Steering subcategories ───────────────────────
    CategoryDef { name_en: "Steering Rack", name_es: "Cremallera de Dirección", slug: "steering-rack", system: "chassis", parent_slug: Some("steering"), aliases: &["rack and pinion"] },
    CategoryDef { name_en: "Power Steering Pump", name_es: "Bomba de Dirección Hidráulica", slug: "ps-pump", system: "chassis", parent_slug: Some("steering"), aliases: &["ps pump"] },
    CategoryDef { name_en: "Tie Rod", name_es: "Terminal de Dirección", slug: "tie-rod", system: "chassis", parent_slug: Some("steering"), aliases: &[] },

    // ─── Body subcategories ───────────────────────────
    CategoryDef { name_en: "Bumper", name_es: "Defensa", slug: "bumper", system: "body", parent_slug: Some("body"), aliases: &[] },
    CategoryDef { name_en: "Hood", name_es: "Cofre", slug: "hood", system: "body", parent_slug: Some("body"), aliases: &["bonnet"] },
    CategoryDef { name_en: "Door Assembly", name_es: "Ensamble de Puerta", slug: "door", system: "body", parent_slug: Some("body"), aliases: &[] },
    CategoryDef { name_en: "Fender", name_es: "Salpicadera", slug: "fender", system: "body", parent_slug: Some("body"), aliases: &["wing"] },
    CategoryDef { name_en: "Grille", name_es: "Parrilla", slug: "grille", system: "body", parent_slug: Some("body"), aliases: &["grill"] },
    CategoryDef { name_en: "Mirror", name_es: "Espejo", slug: "mirror", system: "body", parent_slug: Some("body"), aliases: &["side mirror", "wing mirror"] },

    // ─── Lighting subcategories ───────────────────────
    CategoryDef { name_en: "Headlight", name_es: "Faro Delantero", slug: "headlight", system: "electrical", parent_slug: Some("lighting"), aliases: &["headlamp"] },
    CategoryDef { name_en: "Tail Light", name_es: "Calavera", slug: "tail-light", system: "electrical", parent_slug: Some("lighting"), aliases: &["taillight", "rear light"] },
    CategoryDef { name_en: "Fog Light", name_es: "Faro de Niebla", slug: "fog-light", system: "electrical", parent_slug: Some("lighting"), aliases: &[] },

    // ─── HVAC subcategories ───────────────────────────
    CategoryDef { name_en: "AC Compressor", name_es: "Compresor de A/C", slug: "ac-compressor", system: "hvac", parent_slug: Some("hvac"), aliases: &["air conditioning compressor"] },
    CategoryDef { name_en: "Heater Core", name_es: "Radiador de Calefacción", slug: "heater-core", system: "hvac", parent_slug: Some("hvac"), aliases: &[] },
    CategoryDef { name_en: "Blower Motor", name_es: "Motor del Ventilador", slug: "blower-motor", system: "hvac", parent_slug: Some("hvac"), aliases: &["fan motor"] },

    // ─── Cooling subcategories ────────────────────────
    CategoryDef { name_en: "Radiator", name_es: "Radiador", slug: "radiator", system: "powertrain", parent_slug: Some("cooling"), aliases: &[] },
    CategoryDef { name_en: "Water Pump", name_es: "Bomba de Agua", slug: "water-pump", system: "powertrain", parent_slug: Some("cooling"), aliases: &[] },
    CategoryDef { name_en: "Cooling Fan", name_es: "Ventilador de Enfriamiento", slug: "cooling-fan", system: "powertrain", parent_slug: Some("cooling"), aliases: &["radiator fan"] },

    // ─── Fuel subcategories ───────────────────────────
    CategoryDef { name_en: "Fuel Pump", name_es: "Bomba de Combustible", slug: "fuel-pump", system: "powertrain", parent_slug: Some("fuel-system"), aliases: &[] },
    CategoryDef { name_en: "Fuel Injector", name_es: "Inyector de Combustible", slug: "fuel-injector", system: "powertrain", parent_slug: Some("fuel-system"), aliases: &["injector"] },
    CategoryDef { name_en: "Fuel Tank", name_es: "Tanque de Combustible", slug: "fuel-tank", system: "powertrain", parent_slug: Some("fuel-system"), aliases: &["gas tank"] },

    // ─── Exhaust subcategories ────────────────────────
    CategoryDef { name_en: "Muffler", name_es: "Mofle", slug: "muffler", system: "powertrain", parent_slug: Some("exhaust"), aliases: &["silencer"] },
    CategoryDef { name_en: "Exhaust Manifold", name_es: "Múltiple de Escape", slug: "exhaust-manifold", system: "powertrain", parent_slug: Some("exhaust"), aliases: &["header"] },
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
            Self::count(&mut stats, self.insert_category(cat, None).await?);
        }

        for cat in CORE_CATEGORIES.iter().filter(|c| c.parent_slug.is_some()) {
            let parent_id = self.find_by_slug(cat.parent_slug.unwrap()).await?;
            Self::count(&mut stats, self.insert_category(cat, parent_id).await?);
        }

        // Field-by-field: `?stats` alone does not count as reading the fields.
        tracing::info!(
            inserted = stats.inserted,
            updated = stats.updated,
            "Category seed complete"
        );
        Ok(stats)
    }

    fn count(stats: &mut SeedStats, inserted: bool) {
        if inserted {
            stats.inserted += 1;
        } else {
            stats.updated += 1;
        }
    }

    /// Returns `true` if the row was created, `false` if an existing row was
    /// updated. `xmax = 0` is the standard way to tell an INSERT from the
    /// UPDATE arm of `ON CONFLICT DO UPDATE`.
    async fn insert_category(
        &self,
        cat: &CategoryDef,
        parent_id: Option<uuid::Uuid>,
    ) -> Result<bool> {
        let row: (bool,) = sqlx::query_as(
            r#"
            INSERT INTO part_categories (id, name_en, name_es, slug, system, parent_id, aliases)
            VALUES ($1, $2, $3, $4, $5, $6, $7)
            ON CONFLICT (slug) DO UPDATE SET
                name_en = EXCLUDED.name_en,
                name_es = EXCLUDED.name_es,
                system = EXCLUDED.system,
                parent_id = EXCLUDED.parent_id,
                aliases = EXCLUDED.aliases
            RETURNING (xmax = 0) AS inserted
            "#,
        )
        // The id is generated here rather than by the database. `@default(uuid())`
        // in schema.prisma is a *client-side* default, so a table created from it
        // has no DB default and this INSERT would fail with a NOT NULL violation.
        .bind(uuid::Uuid::new_v4())
        .bind(cat.name_en)
        .bind(cat.name_es)
        .bind(cat.slug)
        .bind(cat.system)
        .bind(parent_id)
        .bind(cat.aliases.iter().map(|s| s.to_string()).collect::<Vec<_>>())
        .fetch_one(&self.pool)
        .await?;

        Ok(row.0)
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

#[cfg(test)]
mod tests {
    use super::CORE_CATEGORIES;
    use std::collections::HashSet;

    /// Issue #1: the taxonomy is explicitly bilingual. A blank label would
    /// silently render an empty cell in the ES UI, so fail the build instead.
    #[test]
    fn every_category_has_both_language_labels() {
        for cat in CORE_CATEGORIES {
            assert!(!cat.name_en.trim().is_empty(), "{} has empty name_en", cat.slug);
            assert!(!cat.name_es.trim().is_empty(), "{} has empty name_es", cat.slug);
        }
    }

    #[test]
    fn slugs_are_unique() {
        let mut seen = HashSet::new();
        for cat in CORE_CATEGORIES {
            assert!(seen.insert(cat.slug), "duplicate slug: {}", cat.slug);
        }
    }

    /// `seed()` resolves parents by slug, so every `parent_slug` must exist.
    #[test]
    fn every_parent_slug_resolves() {
        for cat in CORE_CATEGORIES {
            if let Some(parent) = cat.parent_slug {
                assert!(
                    CORE_CATEGORIES.iter().any(|c| c.slug == parent),
                    "{} references missing parent {}",
                    cat.slug,
                    parent
                );
            }
        }
    }

    /// The Spanish column must actually be Spanish for the common cases, not a
    /// copy of the English label.
    #[test]
    fn common_categories_are_translated() {
        let spanish = |slug: &str| {
            CORE_CATEGORIES
                .iter()
                .find(|c| c.slug == slug)
                .map(|c| c.name_es)
                .unwrap_or_else(|| panic!("missing slug {slug}"))
        };

        assert_eq!(spanish("brakes"), "Frenos");
        assert_eq!(spanish("engine"), "Motor");
        assert_eq!(spanish("radiator"), "Radiador");
        assert_eq!(spanish("muffler"), "Mofle");
    }
}
