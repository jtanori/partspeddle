import { describe, expect, it, vi, afterEach } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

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
  /** Every `*.ts` under the given roots, excluding tests and build output. */
  function sourceFiles(): string[] {
    const roots = ['services', 'packages'].map((d) => join(REPO_ROOT, d));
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
        } else if (entry.endsWith('.ts') && !entry.includes('.test.')) {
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
    const offenders: string[] = [];
    for (const file of sourceFiles()) {
      const src = code(file);
      if (/process\.env\.(JWT_SECRET|COOKIE_SECRET)\s*(\?\?|\|\|)/.test(src)) {
        offenders.push(file.replace(`${REPO_ROOT}/`, ''));
      }
    }
    expect(offenders).toEqual([]);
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
