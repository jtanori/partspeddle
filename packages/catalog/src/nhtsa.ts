/**
 * NHTSA vPIC ingestion logic (Issue #3).
 *
 * Pure TypeScript port of the Rust importer's parsing/normalisation rules so
 * the acceptance criteria are testable without network or database access.
 * `engines/fitment-engine` mirrors these rules for production throughput.
 */

/** The 25 core makes PartsPeddle seeds (US/MX cross-border demand). */
export const CORE_MAKES = [
  'HONDA',
  'TOYOTA',
  'NISSAN',
  'FORD',
  'CHEVROLET',
  'VOLKSWAGEN',
  'HYUNDAI',
  'KIA',
  'MAZDA',
  'SUBARU',
  'BMW',
  'MERCEDES-BENZ',
  'AUDI',
  'LEXUS',
  'ACURA',
  'INFINITI',
  'DODGE',
  'JEEP',
  'CHRYSLER',
  'RAM',
  'GMC',
  'CADILLAC',
  'BUICK',
  'LINCOLN',
  'MITSUBISHI',
] as const;

export type CoreMake = (typeof CORE_MAKES)[number];

/** Years the importer is required to cover (Issue #3). */
export const MIN_YEAR = 1995;
export const MAX_YEAR = 2025;

export interface MakeRecord {
  makeId: number;
  makeName: string;
}

export interface ModelRecord {
  modelId: number;
  modelName: string;
  makeId: number;
  makeName: string;
}

/** A row destined for the `vehicles` table. */
export interface VehicleRecord {
  make: string;
  model: string;
  year: number;
  trim: string;
  region: 'USDM' | 'MEXDM' | 'CADM';
  /** Deduplication key — also the SQL unique constraint. */
  dedupeKey: string;
}

/** Raw shape returned by `GET /vehicles/GetModelsForMakeYear/make/:make/modelyear/:year`. */
interface NhtsaModelsResponse {
  Count?: number;
  Results?: Array<{
    Model_ID?: number | string;
    Model_Name?: string;
    Make_ID?: number | string;
    Make_Name?: string;
  }>;
}

/**
 * Normalises a manufacturer/model name for storage and matching.
 *
 * NHTSA is inconsistent: `MERCEDES-BENZ` vs `Mercedes Benz`, trailing spaces,
 * `BMW of North America`. Collapsing separators to single spaces and uppercasing
 * keeps `vehicles.make` comparable across feeds.
 */
export function normalizeName(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // strip diacritics: CITROËN -> CITROEN
    .replace(/[*#]/g, '') // NHTSA marks imports with trailing markers
    .replace(/[^\w\s-]/g, ' ') // punctuation -> space
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

/** Make names that must not be split on the hyphen (e.g. MERCEDES-BENZ). */
const HYPHENATED_MAKES = new Set(['MERCEDES-BENZ', 'ROLLS-ROYCE', 'ALFA-ROMEO', 'GREAT-WALL']);

export function normalizeMake(raw: string): string {
  const normalized = normalizeName(raw);
  if (HYPHENATED_MAKES.has(normalized)) return normalized;
  // "Mercedes Benz" must agree with "Mercedes-Benz" for dedupe to work.
  return normalized === 'MERCEDES BENZ' ? 'MERCEDES-BENZ' : normalized.replace(/-/g, ' ');
}

export function normalizeModel(raw: string): string {
  return normalizeName(raw);
}

/**
 * Builds the stable dedupe key for a vehicle row.
 *
 * Mirrors the `ON CONFLICT (make, model, year, trim, engine_code)` constraint:
 * the same (make, model, year) pair must never be inserted twice even when it
 * arrives from several feed variants.
 */
export function dedupeKey(make: string, model: string, year: number, trim = ''): string {
  return [normalizeMake(make), normalizeModel(model), String(year), normalizeName(trim)].join('|');
}

export function isCoreMake(make: string): boolean {
  return (CORE_MAKES as readonly string[]).includes(normalizeMake(make));
}

/**
 * Parses a vPIC models response into vehicle rows, dropping duplicates and
 * anything outside the requested makes/years.
 */
export function parseModelsResponse(
  payload: NhtsaModelsResponse,
  options: { year: number; make?: string; region?: VehicleRecord['region'] },
): VehicleRecord[] {
  const { year, region = 'USDM' } = options;

  if (!Number.isInteger(year) || year < MIN_YEAR || year > MAX_YEAR) {
    throw new RangeError(`Year ${year} outside supported range ${MIN_YEAR}-${MAX_YEAR}`);
  }

  const seen = new Set<string>();
  const records: VehicleRecord[] = [];

  for (const row of payload.Results ?? []) {
    const makeName = row.Make_Name;
    const modelName = row.Model_Name;
    if (!makeName || !modelName) continue;

    const make = normalizeMake(makeName);
    const model = normalizeModel(modelName);
    if (make.length === 0 || model.length === 0) continue;

    // The endpoint is per-make; guard against cross-make rows in the payload.
    if (options.make && make !== normalizeMake(options.make)) continue;

    const key = dedupeKey(make, model, year);
    if (seen.has(key)) continue;
    seen.add(key);

    records.push({ make, model, year, trim: '', region, dedupeKey: key });
  }

  return records;
}

/**
 * Deduplicates a combined set of vehicle records (e.g. from several years).
 * First occurrence wins so the cheapest/smallest payload is kept.
 */
export function dedupeVehicles(records: VehicleRecord[]): VehicleRecord[] {
  const seen = new Set<string>();
  const out: VehicleRecord[] = [];
  for (const record of records) {
    const key = record.dedupeKey || dedupeKey(record.make, record.model, record.year, record.trim);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...record, dedupeKey: key });
  }
  return out;
}

/**
 * Builds the SQL VALUES list for a chunked upsert.
 *
 * `ON CONFLICT DO NOTHING` on the natural key makes re-running the importer
 * idempotent.
 */
export function buildUpsertSql(recordCount: number, startIndex = 1): string {
  if (recordCount <= 0) throw new RangeError('recordCount must be positive');

  const tuples: string[] = [];
  for (let i = 0; i < recordCount; i++) {
    const base = startIndex + i * 6;
    tuples.push(`($${base}, $${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5})`);
  }

  return [
    'INSERT INTO vehicles (make, model, year, trim, region, engine_code)',
    `VALUES ${tuples.join(',\n       ')}`,
    'ON CONFLICT (make, model, year, trim, engine_code) DO NOTHING',
    'RETURNING id',
  ].join('\n');
}

/**
 * A minimal token-bucket throttle enforcing a fixed minimum gap between calls.
 * Used to keep the importer to <= 10 req/sec against vPIC.
 */
export class RateLimiter {
  private lastAt = 0;

  constructor(
    private readonly minGapMs: number = 100,
    private readonly now: () => number = () => Date.now(),
    private readonly sleep: (ms: number) => Promise<void> = (ms) =>
      new Promise((resolve) => setTimeout(resolve, ms)),
  ) {}

  /**
   * Resolves once it is safe to issue the next request.
   *
   * The timestamp is recorded *after* sleeping; recording it before would let
   * the next caller compute a gap against the pre-sleep clock and wait again.
   */
  async acquire(): Promise<void> {
    const elapsed = this.now() - this.lastAt;
    const wait = this.minGapMs - elapsed;
    if (wait > 0) await this.sleep(wait);
    this.lastAt = this.now();
  }
}

/** Builds the vPIC URL for a make/year model query. */
export function modelsForMakeYearUrl(
  make: string,
  year: number,
  baseUrl = 'https://vpic.nhtsa.dot.gov/api',
): string {
  const encoded = encodeURIComponent(make.trim());
  return `${baseUrl.replace(/\/$/, '')}/vehicles/GetModelsForMakeYear/make/${encoded}/modelyear/${year}?format=json`;
}

/** Years the importer should iterate for the Issue #3 acceptance criteria. */
export function yearRange(startYear: number, endYear: number): number[] {
  const start = Math.max(startYear, MIN_YEAR);
  const end = Math.min(endYear, MAX_YEAR);
  if (start > end) return [];
  return Array.from({ length: end - start + 1 }, (_, i) => start + i);
}
