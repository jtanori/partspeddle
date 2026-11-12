import { describe, expect, it, vi, afterEach } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

/**
 * Issue #2, Feature List item 3 and Constraint:
 *
 *   Throw error on boot if `JWT_SECRET` is unset in production (remove
 *   hardcoded fallbacks).
 *
 *   MUST NOT use `'dev-secret-change-me'` when `NODE_ENV=production`.
 *
 * `packages/auth/src/secrets.test.ts` already covers the resolver in isolation.
 * These cases cover the part that actually decides whether a process starts:
 * the service wiring resolves the secret at module load, so a production boot
 * with no secret must fail rather than run with a value published in this repo.
 */

const REPO_ROOT = resolve(__dirname, '../../../..');

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('production secret guard — boot behaviour (Issue #2)', () => {
  it('refuses to load the auth middleware in production without JWT_SECRET', async () => {
    vi.resetModules();
    vi.stubEnv('NODE_ENV', 'production');
    delete process.env.JWT_SECRET;

    // `middleware/auth` resolves the secret at module scope, which is what runs
    // during boot. If this resolves instead of rejecting, the service started
    // with the development default and every token is forgeable.
    await expect(import('../../src/middleware/auth')).rejects.toThrow(/JWT_SECRET is not set/);
  });

  it('loads in production once JWT_SECRET is configured', async () => {
    vi.resetModules();
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('JWT_SECRET', 'a-real-production-secret-at-least-32-chars');

    const mod = await import('../../src/middleware/auth');
    expect(typeof mod.requireAuth).toBe('function');
  });

  it('still loads outside production using the documented dev fallback', async () => {
    vi.resetModules();
    vi.stubEnv('NODE_ENV', 'development');
    delete process.env.JWT_SECRET;

    const mod = await import('../../src/middleware/auth');
    expect(typeof mod.requireAuth).toBe('function');
  });
});

describe('no hardcoded secret fallbacks survive in service code (Issue #2)', () => {
  /**
   * Every TS/JS source file under the application roots, excluding tests,
   * declarations and build output.
   *
   * `apps/` is included deliberately: a fallback introduced in the gateway or
   * the Next.js app would leak the same secret, and scanning only `services/`
   * and `packages/` left that path open.
   */
  const SOURCE_ROOTS = ['services', 'packages', 'apps'];

  /**
   * Hardcoded independently of `SOURCE_ROOTS` on purpose.
   *
   * A self-check that loops over the same constant the scan uses cannot notice
   * that constant being narrowed — remove `apps` from both and it still passes.
   * This list is the contract: if the scan is deliberately narrowed, this
   * literal has to be changed too, in a diff a reviewer will see.
   */
  const EXPECTED_ROOTS = ['services', 'packages', 'apps'];
  const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.js', '.mjs', '.cjs'];

  /**
   * Top-level directory of `file` relative to `base`.
   *
   * Compares path *segments*, not substrings. `file.includes('/apps/')` is true
   * for every file when the checkout itself lives under a directory called
   * `apps` (e.g. `/tmp/apps/partspeddle/...`), so a substring test would report
   * `apps/` as scanned without ever walking it.
   */
  function rootOf(file: string, base: string = REPO_ROOT): string {
    return relative(base, file).split(sep)[0];
  }

  function sourceFiles(): string[] {
    const roots = SOURCE_ROOTS.map((d) => join(REPO_ROOT, d));
    const found: string[] = [];

    const walk = (dir: string) => {
      let entries: string[];
      try {
        entries = readdirSync(dir);
      } catch {
        return;
      }
      for (const entry of entries) {
        if (entry === 'node_modules' || entry === 'dist' || entry === '.next') continue;
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) {
          walk(full);
        } else if (
          SOURCE_EXTENSIONS.some((ext) => entry.endsWith(ext)) &&
          !entry.includes('.test.') &&
          !entry.includes('.spec.') &&
          !entry.endsWith('.d.ts')
        ) {
          found.push(full);
        }
      }
    };

    for (const root of roots) walk(root);
    return found;
  }

  /** Source with comments removed, so prose about the bug is not flagged. */
  function code(file: string): string {
    return readFileSync(file, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
  }

  it('never reads a secret with an inline fallback', () => {
    // `process.env.JWT_SECRET ?? '…'` at a call site bypasses resolveSecret()
    // entirely, which is exactly how the production leak was introduced.
    // Matches both `process.env.JWT_SECRET ??` and `process.env['JWT_SECRET'] ??`:
    // bracket notation is the same leak with a different shape.
    const INLINE_FALLBACK =
      /process\.env(?:\.(?:JWT_SECRET|COOKIE_SECRET)|\[\s*['"](?:JWT_SECRET|COOKIE_SECRET)['"]\s*\])\s*(?:\?\?|\|\|)/;

    const offenders: string[] = [];
    for (const file of sourceFiles()) {
      if (INLINE_FALLBACK.test(code(file))) {
        offenders.push(file.replace(`${REPO_ROOT}/`, ''));
      }
    }
    expect(offenders).toEqual([]);
  });

  it('actually scans every application root', () => {
    // Guards the guard: if the walker silently skipped a root (or matched no
    // extensions), the assertions above would pass while checking nothing.
    const files = sourceFiles();
    for (const root of EXPECTED_ROOTS) {
      expect(
        files.some((f) => rootOf(f) === root),
        `no files scanned under ${root}/`,
      ).toBe(true);
    }
  });

  it('identifies a root by path segment, not by substring', () => {
    // Regression for the path-fragile version: if the checkout lives under a
    // directory named `apps`, every absolute path contains `/apps/`.
    const base = '/tmp/apps/pr17c';
    expect(rootOf(`${base}/services/user-service/src/x.ts`, base)).toBe('services');
    expect(rootOf(`${base}/apps/web/src/x.ts`, base)).toBe('apps');
    // The old substring test would have claimed this file lives under apps/.
    expect(`${base}/services/user-service/src/x.ts`.includes('/apps/')).toBe(true);
    // And the segment-aware version correctly says it does not.
    expect(rootOf(`${base}/services/user-service/src/x.ts`, base)).toBe('services');
  });

  it('keeps the development secret literal in exactly one place', () => {
    // The literal must live in secrets.ts so it can never be reached when
    // NODE_ENV=production; a copy elsewhere is a leak waiting to happen.
    const holders = sourceFiles()
      .filter((file) => readFileSync(file, 'utf8').includes('dev-secret-change-me'))
      .map((file) => file.replace(`${REPO_ROOT}/`, ''));

    expect(holders).toEqual(['packages/auth/src/secrets.ts']);
  });
});
