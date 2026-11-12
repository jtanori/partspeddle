-- Fitment engine initial schema.
--
-- This migration is deliberately IDEMPOTENT (`IF NOT EXISTS` everywhere).
-- `schema.prisma` is the source of truth and `make setup` runs
-- `prisma migrate dev` first, which already creates these six tables. SQLx then
-- runs this file on boot; without the guards it aborted with
-- `relation "vehicles" already exists`.
--
-- The guards do not weaken the SQLx-first path: a fresh database still gets
-- every table, index, function and trigger from here.
--
-- NOTE: because this file was edited (bilingual columns, gen_random_uuid,
-- submodel), its checksum no longer matches any database that already recorded
-- version 20250101000001. That fails with `VersionMismatch(20250101000001)`.
-- One-time remediation for an existing dev database:
--   DELETE FROM _sqlx_migrations WHERE version = 20250101000001;
-- Re-running is safe precisely because every statement is idempotent.

-- Enable extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pg_trgm";

-- ─────────────────────────────────────────────────────────
-- Vehicles
-- ─────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS vehicles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    make VARCHAR(50) NOT NULL,
    model VARCHAR(100) NOT NULL,
    year SMALLINT NOT NULL CHECK (year >= 1900 AND year <= 2100),
    trim VARCHAR(100),
    submodel VARCHAR(50),
    engine_code VARCHAR(30),
    engine_displacement DECIMAL(3,1),
    engine_cylinders SMALLINT,
    transmission_type VARCHAR(20),
    drive_type VARCHAR(10),
    body_style VARCHAR(30),
    region VARCHAR(20) NOT NULL DEFAULT 'USDM',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    
    UNIQUE(make, model, year, trim, engine_code)
);

CREATE INDEX IF NOT EXISTS idx_vehicles_ymm ON vehicles(year, make, model);
-- The NHTSA importer inserts bare YMM rows (trim/engine_code NULL) and upserts
-- with ON CONFLICT (make, model, year) WHERE trim IS NULL AND engine_code IS NULL.
-- The 5-column UNIQUE above cannot dedupe those: in SQL, NULL is never equal to
-- NULL, so repeated imports would insert duplicate vehicle rows forever.
CREATE UNIQUE INDEX IF NOT EXISTS uq_vehicles_ymm_no_variant ON vehicles(make, model, year)
    WHERE trim IS NULL AND engine_code IS NULL;
CREATE INDEX IF NOT EXISTS idx_vehicles_make_trgm ON vehicles USING gin (make gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_vehicles_model_trgm ON vehicles USING gin (model gin_trgm_ops);

-- ─────────────────────────────────────────────────────────
-- Part categories (hierarchical taxonomy)
-- ─────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS part_categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name_en VARCHAR(100) NOT NULL,
    name_es VARCHAR(100) NOT NULL,
    parent_id UUID REFERENCES part_categories(id) ON DELETE SET NULL,
    slug VARCHAR(100) UNIQUE NOT NULL,
    system VARCHAR(50),
    aliases TEXT[] DEFAULT ARRAY[]::TEXT[],
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_categories_parent ON part_categories(parent_id);
CREATE INDEX IF NOT EXISTS idx_categories_slug ON part_categories(slug);
CREATE INDEX IF NOT EXISTS idx_categories_aliases ON part_categories USING gin (aliases);

-- ─────────────────────────────────────────────────────────
-- OEM Parts
-- ─────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS oem_parts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    part_number VARCHAR(50) NOT NULL UNIQUE,
    part_number_normalized VARCHAR(50) NOT NULL,
    manufacturer VARCHAR(50),
    category_id UUID REFERENCES part_categories(id) ON DELETE SET NULL,
    description TEXT,
    specifications JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_oem_parts_normalized ON oem_parts(part_number_normalized);
-- The inventory importer upserts with
--   ON CONFLICT (part_number_normalized) DO UPDATE
-- so the column must carry a UNIQUE constraint, not merely an index.
CREATE UNIQUE INDEX IF NOT EXISTS uq_oem_parts_normalized ON oem_parts(part_number_normalized);
CREATE INDEX IF NOT EXISTS idx_oem_parts_category ON oem_parts(category_id);
CREATE INDEX IF NOT EXISTS idx_oem_parts_manufacturer ON oem_parts(manufacturer);
CREATE INDEX IF NOT EXISTS idx_oem_parts_specs ON oem_parts USING gin (specifications);

-- ─────────────────────────────────────────────────────────
-- Fitment (Part ↔ Vehicle)
-- ─────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS fitment (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    oem_part_id UUID NOT NULL REFERENCES oem_parts(id) ON DELETE CASCADE,
    vehicle_id UUID NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
    position VARCHAR(30),
    quantity_needed SMALLINT NOT NULL DEFAULT 1,
    notes TEXT,
    source VARCHAR(30) NOT NULL,
    confidence DECIMAL(3,2) NOT NULL DEFAULT 1.0 CHECK (confidence >= 0 AND confidence <= 1),
    verified_at TIMESTAMPTZ,
    verified_by UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    
    UNIQUE(oem_part_id, vehicle_id, position)
);

CREATE INDEX IF NOT EXISTS idx_fitment_part ON fitment(oem_part_id);
CREATE INDEX IF NOT EXISTS idx_fitment_vehicle ON fitment(vehicle_id);
CREATE INDEX IF NOT EXISTS idx_fitment_confidence ON fitment(confidence DESC);

-- ─────────────────────────────────────────────────────────
-- Interchange (Part A ↔ Part B)
-- ─────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS interchange (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    part_a_id UUID NOT NULL REFERENCES oem_parts(id) ON DELETE CASCADE,
    part_b_id UUID NOT NULL REFERENCES oem_parts(id) ON DELETE CASCADE,
    interchange_type VARCHAR(20) NOT NULL CHECK (interchange_type IN ('exact', 'compatible', 'superseded')),
    source VARCHAR(30) NOT NULL,
    confidence DECIMAL(3,2) NOT NULL DEFAULT 1.0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    
    UNIQUE(part_a_id, part_b_id),
    CHECK (part_a_id != part_b_id)
);

CREATE INDEX IF NOT EXISTS idx_interchange_a ON interchange(part_a_id);
CREATE INDEX IF NOT EXISTS idx_interchange_b ON interchange(part_b_id);

-- ─────────────────────────────────────────────────────────
-- VIN cache (to avoid repeated NHTSA calls)
-- ─────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS vin_cache (
    vin CHAR(17) PRIMARY KEY,
    vehicle_id UUID REFERENCES vehicles(id) ON DELETE SET NULL,
    raw_response JSONB NOT NULL,
    decoded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ─────────────────────────────────────────────────────────
-- Updated_at trigger
-- ─────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ language 'plpgsql';

DROP TRIGGER IF EXISTS update_vehicles_updated_at ON vehicles;
CREATE TRIGGER update_vehicles_updated_at BEFORE UPDATE ON vehicles
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

DROP TRIGGER IF EXISTS update_oem_parts_updated_at ON oem_parts;
CREATE TRIGGER update_oem_parts_updated_at BEFORE UPDATE ON oem_parts
    FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
