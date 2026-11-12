import { describe, expect, it, vi } from 'vitest';
import {
  CORE_MAKES,
  MAX_YEAR,
  MIN_YEAR,
  RateLimiter,
  buildUpsertSql,
  dedupeKey,
  dedupeVehicles,
  isCoreMake,
  modelsForMakeYearUrl,
  normalizeMake,
  normalizeModel,
  normalizeName,
  parseModelsResponse,
  yearRange,
  type VehicleRecord,
} from './nhtsa';

describe('name normalisation', () => {
  it('uppercases and collapses whitespace', () => {
    expect(normalizeName('  toyota   camry ')).toBe('TOYOTA CAMRY');
  });

  it('strips diacritics', () => {
    expect(normalizeName('Citroën')).toBe('CITROEN');
  });

  it('removes NHTSA import markers without touching hyphens', () => {
    expect(normalizeName('BMW*')).toBe('BMW');
    expect(normalizeName('MERCEDES-BENZ#')).toBe('MERCEDES-BENZ');
  });

  it('keeps hyphenated makes intact', () => {
    expect(normalizeMake('Mercedes-Benz')).toBe('MERCEDES-BENZ');
    expect(normalizeMake('MERCEDES BENZ')).toBe('MERCEDES-BENZ');
  });

  it('preserves meaningful hyphens in model names', () => {
    expect(normalizeModel('F-150')).toBe('F-150');
    expect(normalizeModel('CR-V')).toBe('CR-V');
  });

  it('maps hyphen/space variants of hyphenated makes to one key', () => {
    expect(normalizeMake('Mercedes Benz')).toBe(normalizeMake('Mercedes-Benz'));
  });
});

describe('core make set', () => {
  it('covers exactly the 25 target makes from Issue #3', () => {
    expect(CORE_MAKES).toHaveLength(25);
    expect(new Set(CORE_MAKES).size).toBe(25);
  });

  it('recognises makes regardless of case or punctuation', () => {
    expect(isCoreMake('toyota')).toBe(true);
    expect(isCoreMake('Mercedes-Benz')).toBe(true);
    expect(isCoreMake('MERCEDES BENZ')).toBe(true);
    expect(isCoreMake('Ferrari')).toBe(false);
  });
});

describe('year range', () => {
  it('covers 1995-2025 as required', () => {
    expect(MIN_YEAR).toBe(1995);
    expect(MAX_YEAR).toBe(2025);
    expect(yearRange(1995, 2025)).toHaveLength(31);
  });

  it('clamps requests outside the supported window', () => {
    expect(yearRange(1990, 1996)).toEqual([1995, 1996]);
    expect(yearRange(2024, 2030)).toEqual([2024, 2025]);
  });

  it('returns nothing for an inverted range', () => {
    expect(yearRange(2020, 2010)).toEqual([]);
  });
});

describe('parseModelsResponse', () => {
  const payload = {
    Count: 4,
    Results: [
      { Model_ID: 1, Model_Name: 'Camry', Make_ID: 448, Make_Name: 'Toyota' },
      { Model_ID: 2, Model_Name: 'Camry', Make_ID: 448, Make_Name: 'TOYOTA ' },
      { Model_ID: 3, Model_Name: 'Corolla', Make_ID: 448, Make_Name: 'Toyota' },
      { Model_ID: 4, Model_Name: 'Corolla', Make_ID: 448, Make_Name: 'Toyota' },
    ],
  };

  it('acceptance: imports 2015-2025 Toyota models as normalised records', () => {
    const rows = parseModelsResponse(payload, { year: 2015, make: 'Toyota' });

    expect(rows).toHaveLength(2); // Camry + Corolla, duplicates removed
    for (const row of rows) {
      expect(row.make).toBe('TOYOTA');
      expect(row.model).toMatch(/^(CAMRY|COROLLA)$/);
      expect(row.year).toBe(2015);
      expect(row.trim).toBe('');
      expect(row.region).toBe('USDM');
    }
  });

  it('deduplicates case/whitespace variants of the same model', () => {
    const rows = parseModelsResponse(
      {
        Results: [
          { Make_Name: 'Toyota', Model_Name: 'Camry' },
          { Make_Name: 'TOYOTA', Model_Name: ' camry ' },
        ],
      },
      { year: 2020 },
    );
    expect(rows).toHaveLength(1);
  });

  it('drops rows from other makes', () => {
    const rows = parseModelsResponse(
      {
        Results: [
          { Make_Name: 'Toyota', Model_Name: 'Camry' },
          { Make_Name: 'Honda', Model_Name: 'Accord' },
        ],
      },
      { year: 2020, make: 'Toyota' },
    );
    expect(rows.map((r) => r.model)).toEqual(['CAMRY']);
  });

  it('skips malformed rows instead of throwing', () => {
    const rows = parseModelsResponse(
      {
        Results: [
          { Model_Name: 'Camry' }, // no make
          { Make_Name: 'Toyota' }, // no model
          { Make_Name: 'Toyota', Model_Name: 'Camry' },
        ] as never,
      },
      { year: 2020 },
    );
    expect(rows).toHaveLength(1);
  });

  it('handles an empty result set', () => {
    expect(parseModelsResponse({ Count: 0, Results: [] }, { year: 2020 })).toEqual([]);
  });

  it('rejects out-of-range years', () => {
    expect(() => parseModelsResponse({ Results: [] }, { year: 1990 })).toThrow(RangeError);
    expect(() => parseModelsResponse({ Results: [] }, { year: 2030 })).toThrow(RangeError);
  });
});

describe('deduplication and upsert', () => {
  const record = (over: Partial<VehicleRecord> = {}): VehicleRecord => ({
    make: 'TOYOTA',
    model: 'CAMRY',
    year: 2020,
    trim: '',
    region: 'USDM',
    dedupeKey: dedupeKey('TOYOTA', 'CAMRY', 2020),
    ...over,
  });

  it('builds a stable key from make, model, year and trim', () => {
    expect(dedupeKey('Toyota', 'Camry', 2020)).toBe('TOYOTA|CAMRY|2020|');
    expect(dedupeKey('toyota ', ' camry', 2020)).toBe(dedupeKey('TOYOTA', 'CAMRY', 2020));
  });

  it('keeps the first occurrence of each vehicle', () => {
    const out = dedupeVehicles([
      record(),
      record({ region: 'MEXDM' }),
      record({ model: 'COROLLA', dedupeKey: dedupeKey('TOYOTA', 'COROLLA', 2020) }),
    ]);
    expect(out).toHaveLength(2);
    expect(out[0].region).toBe('USDM');
  });

  it('emits an idempotent ON CONFLICT DO NOTHING upsert', () => {
    const sql = buildUpsertSql(2);
    expect(sql).toContain('INSERT INTO vehicles');
    expect(sql).toContain('ON CONFLICT (make, model, year, trim, engine_code) DO NOTHING');
    expect(sql).toContain('($1, $2, $3, $4, $5, $6)');
    expect(sql).toContain('($7, $8, $9, $10, $11, $12)');
  });

  it('rejects nonsensical batch sizes', () => {
    expect(() => buildUpsertSql(0)).toThrow(RangeError);
  });
});

describe('rate limiting', () => {
  it('waits 100ms between requests by default', async () => {
    let clock = 1_000;
    const sleeps: number[] = [];
    const limiter = new RateLimiter(
      100,
      () => clock,
      async (ms) => {
        sleeps.push(ms);
        clock += ms;
      },
    );

    await limiter.acquire(); // first call never waits
    await limiter.acquire();
    await limiter.acquire();

    expect(sleeps).toEqual([100, 100]);
  });

  it('does not wait when the gap has already elapsed', async () => {
    let clock = 0;
    const sleeps: number[] = [];
    const limiter = new RateLimiter(
      100,
      () => clock,
      async (ms) => {
        sleeps.push(ms);
        clock += ms;
      },
    );

    await limiter.acquire(); // first call primes the window (may wait once)
    sleeps.length = 0;

    clock += 500; // slow network already exceeded the gap
    await limiter.acquire();

    expect(sleeps).toEqual([]);
  });
});

describe('vPIC url construction', () => {
  it('builds the per-make, per-year endpoint', () => {
    expect(modelsForMakeYearUrl('Toyota', 2020)).toBe(
      'https://vpic.nhtsa.dot.gov/api/vehicles/GetModelsForMakeYear/make/Toyota/modelyear/2020?format=json',
    );
  });

  it('url-encodes makes with spaces', () => {
    expect(modelsForMakeYearUrl('Mercedes Benz', 2020)).toContain('Mercedes%20Benz');
  });

  it('tolerates a trailing slash in the base url', () => {
    expect(modelsForMakeYearUrl('Toyota', 2020, 'https://example.test/')).toContain(
      'https://example.test/vehicles/',
    );
  });
});
