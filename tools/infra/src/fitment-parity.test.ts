import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

// tools/infra/src -> repo root
const repoRoot = resolve(__dirname, '../../..');
const script = join(repoRoot, 'scripts/check-fitment-parity.mjs');
const schemaPath = join(repoRoot, 'packages/db/prisma/schema.prisma');
const ddlPath = join(
  repoRoot,
  'engines/fitment-engine/migrations/20250101000001_initial_schema.sql',
);

/**
 * The script reads its two inputs from fixed repo paths, so drift is simulated
 * by temporarily rewriting the real schema file and restoring it.
 */
function withSchema<T>(contents: string, fn: () => T): T {
  const original = readFileSync(schemaPath, 'utf8');
  writeFileSync(schemaPath, contents);
  try {
    return fn();
  } finally {
    writeFileSync(schemaPath, original);
  }
}

function run(): { code: number; output: string } {
  try {
    const out = execFileSync(process.execPath, [script], { encoding: 'utf8', stdio: 'pipe' });
    return { code: 0, output: out };
  } catch (error) {
    const err = error as { status?: number; stdout?: string; stderr?: string };
    return { code: err.status ?? 1, output: `${err.stdout ?? ''}${err.stderr ?? ''}` };
  }
}

describe('fitment schema parity check', () => {
  it('passes on the committed schema', () => {
    const { code, output } = run();
    expect(code).toBe(0);
    expect(output).toContain('match schema.prisma exactly');
  });

  it('reads every table the engine DDL creates', () => {
    const ddl = readFileSync(ddlPath, 'utf8');
    const { output } = run();
    for (const table of ['vehicles', 'part_categories', 'oem_parts', 'fitment']) {
      // `IF NOT EXISTS` is optional: the migration is idempotent.
      expect(ddl).toMatch(new RegExp(`CREATE TABLE (?:IF NOT EXISTS )?${table} \\(`));
      expect(output).toContain(`-> ${table}`);
    }
  });

  it('fails when a snake_case column mapping is lost', () => {
    // Prisma maps field names verbatim, so dropping @map silently renames the
    // column to `engineCode` and every Rust query for `engine_code` breaks.
    const broken = readFileSync(schemaPath, 'utf8').replace(
      'engineCode         String? @map("engine_code")',
      'engineCode         String?',
    );
    expect(broken).not.toBe(readFileSync(schemaPath, 'utf8'));

    const { code, output } = withSchema(broken, run);
    expect(code).toBe(1);
    expect(output).toContain('missing in Prisma: engine_code');
  });

  it('fails when a model has no @@map at all', () => {
    const broken = readFileSync(schemaPath, 'utf8').replace('  @@map("fitment")\n', '');
    const { code, output } = withSchema(broken, run);
    expect(code).toBe(1);
    expect(output).toContain('fitment: no Prisma model has @@map("fitment")');
  });
});
