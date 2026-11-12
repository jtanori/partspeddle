import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

// tools/infra/src -> repo root
const repoRoot = resolve(__dirname, '../../..');
const script = join(repoRoot, 'scripts/validate-schema.mjs');
const schemaPath = join(repoRoot, 'packages/db/prisma/schema.prisma');

/** Run the validator and capture its exit code plus combined output. */
function run(schemaFile: string): { code: number; output: string } {
  try {
    const out = execFileSync(process.execPath, [script, schemaFile], {
      encoding: 'utf8',
      stdio: 'pipe',
    });
    return { code: 0, output: out };
  } catch (error) {
    const err = error as { status?: number; stdout?: string; stderr?: string };
    return { code: err.status ?? 1, output: `${err.stdout ?? ''}${err.stderr ?? ''}` };
  }
}

function withSchema(mutate: (source: string) => string): string {
  const dir = mkdtempSync(join(tmpdir(), 'pp-schema-'));
  const file = join(dir, 'schema.prisma');
  writeFileSync(file, mutate(readFileSync(schemaPath, 'utf8')));
  return file;
}

describe('validate-schema script', () => {
  it('accepts the real schema', () => {
    const { code, output } = run(schemaPath);
    expect(output).toContain('is valid');
    expect(code).toBe(0);
  });

  it('rejects a block comment inside an enum', () => {
    // Regression: `/** ... */` is not valid Prisma comment syntax. It broke
    // `prisma migrate dev` with a P1012 error that only surfaced after an
    // engine download, which is what this script exists to front-run.
    const broken = withSchema((s) =>
      s.replace(
        /^(\s*)\/\/ Buyer opened a dispute.*\n(\s*DISPUTED)$/m,
        '$1/** block comment */\n$2',
      ),
    );

    const { code, output } = run(broken);
    expect(code).toBe(1);
    expect(output).toContain('Error validating');
  });

  it('rejects an unknown model type', () => {
    const broken = withSchema((s) =>
      s.replace('buyerProfile  BuyerProfile?', 'buyerProfile  NoSuchModel?'),
    );

    const { code, output } = run(broken);
    expect(code).toBe(1);
    expect(output).toContain('neither a built-in type');
  });

  it('exits non-zero when the schema file does not exist', () => {
    const { code, output } = run(join(tmpdir(), 'definitely-missing-schema.prisma'));
    expect(code).toBe(1);
    expect(output).toContain('schema not found');
  });
});
