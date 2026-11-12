/**
 * Loads the repo-root `.env` into `process.env` before a service starts.
 *
 * Why a preload instead of a `--env-file` flag or `dotenv`:
 *
 * - `node --env-file` **hard-fails** when the file is missing, which turns a
 *   first-run `make dev` into "node: ../../.env: not found".
 * - `--env-file-if-exists` tolerates a missing file, but only landed in Node
 *   22.9. `.nvmrc` pins Node 20, so it is not usable here.
 * - `dotenv` is only a dependency of `@partspeddle/config`; under pnpm's
 *   isolated node_modules it does not resolve from a service directory, and a
 *   preload that throws ENOENT would be worse than no preload at all.
 *
 * So this file walks up from the current module (or cwd) to find `.env` and
 * parses it directly. Zero dependencies, works on Node 20 and 22, and a
 * missing `.env` is a warning rather than a crash — each service already
 * reports its own missing variables far more clearly.
 *
 * Registered via `tsx watch --import ../_shared/load-env.ts`, so it runs
 * before any module (including `new PrismaClient()`) is evaluated.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Minimal `.env` parser.
 *
 * Deliberately small: `KEY=value`, optional surrounding quotes, `#` comments,
 * blank lines ignored. Values are NOT expanded — a literal `${...}` is kept
 * as-is, which matches how the example file is written.
 */
export function parseEnv(contents: string): Record<string, string> {
  const out: Record<string, string> = {};

  for (const rawLine of contents.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const eq = line.indexOf('=');
    if (eq === -1) continue;

    const key = line.slice(0, eq).trim();
    if (!key) continue;

    let value = line.slice(eq + 1).trim();
    const quoted =
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")));
    if (quoted) value = value.slice(1, -1);

    out[key] = value;
  }

  return out;
}

/** Walk up from `start` looking for a `.env` at a directory level. */
export function findEnvFile(start: string): string | null {
  let dir = resolve(start);
  for (;;) {
    const candidate = join(dir, '.env');
    if (existsSync(candidate)) return candidate;

    const parent = dirname(dir);
    if (parent === dir) return null; // reached the filesystem root
    dir = parent;
  }
}

function load(): void {
  let here: string;
  try {
    here = dirname(fileURLToPath(import.meta.url));
  } catch {
    here = process.cwd();
  }

  const envPath = findEnvFile(here) ?? findEnvFile(process.cwd());

  if (!envPath) {
    // Not fatal: `.env` is gitignored, so a fresh clone has none until
    // `make setup` creates it from `.env.example`.
    console.warn('[load-env] no .env found — using the current environment');
    return;
  }

  const parsed = parseEnv(readFileSync(envPath, 'utf8'));

  for (const [key, value] of Object.entries(parsed)) {
    // Do not clobber anything already set by the caller or CI.
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

load();
