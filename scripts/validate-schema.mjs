/**
 * Validate `schema.prisma` without downloading a Prisma engine.
 *
 * Why this exists:
 *
 * `prisma validate` and `prisma format` both try to fetch a query engine
 * binary before they parse the schema. On a machine that is offline, behind a
 * proxy, or has a blocked `binaries.prisma.sh`, they fail with a network error
 * and never tell you whether the schema itself is valid — which is exactly the
 * failure mode that wastes time on a fresh setup.
 *
 * Prisma ships the schema *parser* as WebAssembly inside the CLI package, so
 * we can drive it directly. That catches every P1012-class error (unknown
 * types, malformed enum members, missing relation fields, bad attributes)
 * with no network access at all.
 *
 * Usage:  node scripts/validate-schema.mjs packages/db/prisma/schema.prisma
 *
 * Exits 0 when the schema is valid, 1 with the formatted errors otherwise.
 */
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..');

const schemaPath = resolve(process.argv[2] ?? join(repoRoot, 'packages/db/prisma/schema.prisma'));

if (!existsSync(schemaPath)) {
  console.error(`✖ schema not found: ${schemaPath}`);
  process.exit(1);
}

/** Collect candidate locations for the Prisma schema wasm glue. */
function findWasmModule() {
  const candidates = [];

  // 1. The standalone wasm package, if the repo has it installed.
  try {
    candidates.push(require.resolve('@prisma/prisma-schema-wasm'));
  } catch {
    /* not installed — fine */
  }

  // 2. The copy shipped inside the `prisma` CLI package (the common case).
  //    `prisma` is a devDependency of packages/db, so resolve from there first.
  const bases = [join(repoRoot, 'packages/db'), repoRoot];
  for (const base of bases) {
    try {
      const pkgJson = require.resolve('prisma/package.json', { paths: [base] });
      candidates.push(join(dirname(pkgJson), 'build/prisma_schema_build.js'));
    } catch {
      /* try the next base */
    }
  }

  return candidates.find((c) => existsSync(c)) ?? null;
}

const wasmPath = findWasmModule();

if (!wasmPath) {
  console.error(
    "✖ Could not locate Prisma's schema wasm.\n" +
      '  Run `pnpm install` first, or install @prisma/prisma-schema-wasm.\n' +
      '  Falling back is not possible: validating in-process would require the\n' +
      '  query engine this script exists to avoid downloading.',
  );
  process.exit(1);
}

/**
 * The wasm reports panics through a global registry. Without this hook, a
 * schema error surfaces as the useless "Cannot read properties of undefined
 * (reading 'set_message')" instead of the actual parser message.
 */
let panicMessage = null;
globalThis.PRISMA_WASM_PANIC_REGISTRY = {
  set_message: (m) => {
    panicMessage = m;
  },
};

const wasm = require(wasmPath);
const schema = readFileSync(schemaPath, 'utf8');

const stripAnsi = (s) => s.replace(/\u001b\[[0-9;]*m/g, '');

try {
  // On success this returns undefined; on failure it throws an Error whose
  // message is a stringified JSON payload with the formatted diagnostics.
  wasm.validate(JSON.stringify({ prismaSchema: schema }));
} catch (error) {
  let message = error?.message ?? String(error);

  try {
    const parsed = JSON.parse(message);
    if (parsed.message) message = parsed.message;
  } catch {
    /* message was not JSON — use it as-is */
  }

  console.error(stripAnsi(message));
  process.exit(1);
}

console.log(`✔ ${schemaPath.replace(repoRoot + '/', '')} is valid`);
