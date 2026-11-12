/**
 * Check that `schema.prisma` and the fitment engine's SQL DDL agree.
 *
 * Why this exists:
 *
 * The six fitment tables (`vehicles`, `part_categories`, `oem_parts`,
 * `fitment`, `interchange`, `vin_cache`) are created by
 * `engines/fitment-engine/migrations/20250101000001_initial_schema.sql` and
 * queried by raw, unquoted SQL from Rust. Prisma only matters for them because
 * `prisma migrate` compares the database against `schema.prisma` — a table it
 * cannot see looks like a table to drop, and a column with the wrong name or
 * type silently breaks every Rust query at runtime.
 *
 * Postgres folds unquoted identifiers to lowercase, and Prisma maps model and
 * field names verbatim (`engineCode` stays `engineCode`). So both the table
 * (`@@map`) and every multi-word column (`@map`) must be spelled in snake_case
 * by hand. That is easy to get wrong and impossible to notice from TypeScript,
 * which is why it is checked here.
 *
 * Usage:  node scripts/check-fitment-parity.mjs
 *
 * Exits 0 when the two agree, 1 with a per-table diff otherwise.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..');

const DDL_PATH = join(
  repoRoot,
  'engines/fitment-engine/migrations/20250101000001_initial_schema.sql',
);
const SCHEMA_PATH = join(repoRoot, 'packages/db/prisma/schema.prisma');

for (const path of [DDL_PATH, SCHEMA_PATH]) {
  if (!existsSync(path)) {
    console.error(`✖ not found: ${path}`);
    process.exit(1);
  }
}

/** Scalar Prisma field types. A field whose type is not here is a relation. */
const SCALAR_TYPE = /^(String|Int|Boolean|DateTime|Decimal|Json|Float|Bytes|BigInt)(\[\])?\??$/;

/** Columns the DDL declares, keyed by table. */
function parseDdl(sql) {
  const tables = new Map();
  // `IF NOT EXISTS` is optional: the migration is idempotent so it can run
  // against a schema `prisma migrate dev` already created.
  const createTable = /CREATE TABLE (?:IF NOT EXISTS )?(\w+) \(([\s\S]*?)\n\);/g;

  for (const match of sql.matchAll(createTable)) {
    const [, table, body] = match;
    const columns = new Set();

    for (const rawLine of body.split('\n')) {
      const line = rawLine.trim();
      // Skip blanks, comments, and table-level constraints — those start with
      // a keyword rather than a column name.
      if (!line || line.startsWith('--')) continue;
      if (/^(UNIQUE|CREATE|CONSTRAINT|PRIMARY|FOREIGN|CHECK)\b/.test(line)) continue;

      const name = line.split(/\s+/)[0].replace(/,$/, '');
      if (name) columns.add(name);
    }

    tables.set(table, columns);
  }

  return tables;
}

/** Tables modelled in `schema.prisma`, keyed by the name it maps to. */
function parsePrisma(schema) {
  const tables = new Map();
  const model = /\nmodel (\w+) \{\n([\s\S]*?)\n\}/g;

  for (const match of schema.matchAll(model)) {
    const [, modelName, body] = match;
    const mapped = body.match(/@@map\("([^"]+)"\)/);
    if (!mapped) continue; // not one of the mapped tables

    const columns = new Set();
    for (const rawLine of body.split('\n')) {
      const line = rawLine.trim();
      if (!line || line.startsWith('//') || line.startsWith('@@')) continue;

      const parts = line.split(/\s+/);
      if (parts.length < 2) continue;
      const [field, type] = parts;

      const mappedField = line.match(/@map\("([^"]+)"\)/);
      if (mappedField) {
        columns.add(mappedField[1]);
      } else if (SCALAR_TYPE.test(type)) {
        columns.add(field);
      }
      // else: a relation field — no column of its own.
    }

    tables.set(mapped[1], { model: modelName, columns });
  }

  return tables;
}

const ddl = parseDdl(readFileSync(DDL_PATH, 'utf8'));
const prisma = parsePrisma(readFileSync(SCHEMA_PATH, 'utf8'));

let failures = 0;
const report = (ok, message) => {
  console.log(`${ok ? '✔' : '✖'} ${message}`);
  if (!ok) failures += 1;
};

// Every DDL table must be modelled, or `prisma migrate` will try to drop it
// the first time it is allowed to reconcile the database with the schema.
for (const [table, ddlColumns] of ddl) {
  const model = prisma.get(table);

  if (!model) {
    report(false, `${table}: no Prisma model has @@map("${table}")`);
    continue;
  }

  const missing = [...ddlColumns].filter((c) => !model.columns.has(c)).sort();
  const extra = [...model.columns].filter((c) => !ddlColumns.has(c)).sort();
  const ok = missing.length === 0 && extra.length === 0;

  report(ok, `${model.model} -> ${table} (${model.columns.size}/${ddlColumns.size} columns)`);
  if (missing.length) console.log(`    missing in Prisma: ${missing.join(', ')}`);
  if (extra.length) console.log(`    not in DDL:       ${extra.join(', ')}`);
}

// A model mapped to a table the DDL never creates is equally broken.
for (const [table, model] of prisma) {
  if (!ddl.has(table))
    report(false, `${model.model}: @@map("${table}") has no CREATE TABLE in the DDL`);
}

if (failures > 0) {
  console.error(`\n${failures} mismatch(es) between schema.prisma and the fitment DDL.`);
  console.error('Rust queries these tables with raw SQL, so names and types must match exactly.');
  process.exit(1);
}

console.log(`\n✔ ${ddl.size} fitment tables match schema.prisma exactly`);
