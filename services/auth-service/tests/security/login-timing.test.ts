import { describe, expect, it } from 'vitest';
import { hashPassword } from '@partspeddle/auth';
import { AuthService, AuthServiceError } from '../../src/services/auth-service';
import type { AuthRepository, UserRecord } from '../../src/services/repository';
import type { Logger } from '@partspeddle/logger';

/**
 * Issue #20 — are the two rejected-login paths distinguishable by duration?
 *
 * The BDD scenario asserts an absolute floor ("at least 100ms"). That measures
 * host speed rather than the property under test: identical code failed at
 * 28.1 ms on Linux and passed on macOS, where the request itself took longer
 * than the floor. A threshold that flips with the hardware is not a gate.
 *
 * This measures the comparison #20 actually asks for — unknown email versus
 * registered email with a wrong password — by interleaving the two paths on one
 * host, in one process, so no network, TLS or HTTP framework noise enters.
 *
 * Two phases, because they answer different questions:
 *
 *   1. writeLatencyMs 0   Is password verification itself symmetric? This is
 *                         what the DUMMY_HASH call in AuthService.login buys.
 *   2. writeLatencyMs 4   What does the bookkeeping on the known-user path cost?
 *                         It performs two writes (updateUser, writeAuditLog) that
 *                         the unknown-user path does not, so the dummy hash
 *                         cannot equalise them. 4 ms is a local Postgres write
 *                         under light load; report the number rather than assume
 *                         it is small.
 *
 * The double returns a fresh record on every call, so failed-login counters and
 * lockout cannot contaminate the comparison (#20 DoD), and every sample asserts
 * the response is the same INVALID_CREDENTIALS/401 as the other path.
 */

// Pairs per phase. Raise it on a noisy machine (TIMING_PAIRS=120), lower it to
// smoke-test the harness itself.
const PAIRS = Number(process.env.TIMING_PAIRS ?? 60);
const WARMUP_PAIRS = 5;
const KNOWN_EMAIL = 'known@example.com';
const CORRECT_PASSWORD = 'CorrectPass123!';
const WRONG_PASSWORD = 'WrongPass123!';

/**
 * The criterion is a *ratio*, not a millisecond bound.
 *
 * An absolute bound is host-dependent and therefore not a gate: the same code
 * measured +0.1ms on a quiet Linux box and +11.2ms on a loaded macOS laptop,
 * where the p50 was 184ms against 21.6ms. That is the same defect as the
 * `>= 100ms` floor this work replaces — a threshold that flips with hardware.
 * A ratio travels: 1.003 and 1.061 are both "indistinguishable"; 2477 (the
 * negative control, dummy verification removed) is not.
 */
const MAX_RATIO_DEVIATION = 0.25;

/** Below this median, a ratio is meaningless noise; fall back to a floor. */
const MIN_BASE_MS = 20;
const SMALL_BASE_MAX_DIFF_MS = 5;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
}

function fakeLogger(): Logger {
  const noop = () => undefined;
  const logger = { info: noop, warn: noop, error: noop, debug: noop } as unknown as Logger;
  return logger;
}

interface Sample {
  ms: number;
  code: string;
}

function makeService(options: { passwordHash: string; writeLatencyMs: number }): AuthService {
  const delay = (ms: number) =>
    ms <= 0 ? Promise.resolve() : new Promise((resolve) => setTimeout(resolve, ms));

  const user = (): UserRecord => ({
    id: 'user-1',
    email: KNOWN_EMAIL,
    passwordHash: options.passwordHash,
    role: 'BUYER',
    country: 'US',
    preferredLang: 'EN',
    emailVerified: true,
    emailVerifiedAt: new Date(0),
    failedLoginAttempts: 0, // reset on every read: lockout must not contaminate
    lockedUntil: null,
    lastLoginAt: null,
    lastLoginIp: null,
    deletedAt: null,
    createdAt: new Date(0),
  });

  const repo = {
    findUserByEmail: async (email: string) => (email === KNOWN_EMAIL ? user() : null),
    updateUser: async () => {
      await delay(options.writeLatencyMs);
    },
    writeAuditLog: async () => {
      await delay(options.writeLatencyMs);
    },
  } as unknown as AuthRepository;

  return new AuthService(repo, fakeLogger(), {
    jwtSecret: 'login-timing-test-secret-0123456789',
    now: () => new Date(0),
  });
}

async function sample(service: AuthService, email: string): Promise<Sample> {
  const started = performance.now();
  try {
    await service.login(
      { email, password: WRONG_PASSWORD } as Parameters<AuthService['login']>[0],
      { ip: '127.0.0.1' },
    );
    return { ms: performance.now() - started, code: 'NO_ERROR' };
  } catch (error) {
    const code = error instanceof AuthServiceError ? error.code : 'UNEXPECTED_ERROR';
    return { ms: performance.now() - started, code };
  }
}

interface PhaseResult {
  unknown: number[];
  known: number[];
  codes: Set<string>;
}

async function runPhase(writeLatencyMs: number): Promise<PhaseResult> {
  const passwordHash = await hashPassword(CORRECT_PASSWORD);
  const service = makeService({ passwordHash, writeLatencyMs });
  const unknown: number[] = [];
  const known: number[] = [];
  const codes = new Set<string>();

  for (let i = 0; i < PAIRS + WARMUP_PAIRS; i += 1) {
    // Interleaved, one pair at a time: drift in machine load hits both paths
    // rather than one of them.
    const a = await sample(service, `unknown-${i}@example.com`);
    const b = await sample(service, KNOWN_EMAIL);
    codes.add(a.code);
    codes.add(b.code);
    if (i < WARMUP_PAIRS) continue; // discard JIT and cache warmup
    unknown.push(a.ms);
    known.push(b.ms);
  }

  return { unknown, known, codes };
}

function report(label: string, result: PhaseResult): number {
  const medUnknown = median(result.unknown);
  const medKnown = median(result.known);
  const diff = medKnown - medUnknown;

  console.log(
    [
      '',
      `  ${label}`,
      `    n=${result.unknown.length} pairs, interleaved, one process`,
      `    unknown email          min ${Math.min(...result.unknown).toFixed(1)}ms  ` +
        `p50 ${medUnknown.toFixed(1)}ms  p90 ${percentile(result.unknown, 90).toFixed(1)}ms  ` +
        `max ${Math.max(...result.unknown).toFixed(1)}ms`,
      `    known email, wrong pw  min ${Math.min(...result.known).toFixed(1)}ms  ` +
        `p50 ${medKnown.toFixed(1)}ms  p90 ${percentile(result.known, 90).toFixed(1)}ms  ` +
        `max ${Math.max(...result.known).toFixed(1)}ms`,
      `    median(known) - median(unknown) = ${diff >= 0 ? '+' : ''}${diff.toFixed(1)}ms   ` +
        `ratio ${(medKnown / medUnknown).toFixed(3)}`,
    ].join('\n'),
  );

  return diff;
}

describe('login timing: unknown email vs wrong password (Issue #20)', () => {
  it('returns the same response for both paths', async () => {
    const result = await runPhase(0);
    expect([...result.codes]).toEqual(['INVALID_CREDENTIALS']);
  });

  it('verification itself is symmetric (what the dummy hash buys)', async () => {
    const result = await runPhase(0);
    const diff = report('phase 1: in-memory writes (hashing only)', result);
    const base = median(result.unknown);
    const ratio = median(result.known) / base;

    if (base < MIN_BASE_MS) {
      // Too fast to divide by: judge the absolute gap instead.
      expect(Math.abs(diff)).toBeLessThanOrEqual(SMALL_BASE_MAX_DIFF_MS);
    } else {
      expect(Math.abs(ratio - 1)).toBeLessThanOrEqual(MAX_RATIO_DEVIATION);
    }
  });

  it('quantifies the bookkeeping the unknown path does not do', async () => {
    const writeLatencyMs = 4;
    const result = await runPhase(writeLatencyMs);
    const diff = report(
      `phase 2: ${writeLatencyMs}ms per write (known path does two, unknown none)`,
      result,
    );
    // Two writes at 4ms account for ~8ms. Allow for measurement noise
    // proportional to the machine, but anything beyond the two writes plus that
    // slack is a third database round trip nobody documented.
    const slack = Math.max(5, 0.15 * median(result.unknown));
    expect(diff).toBeLessThanOrEqual(2 * writeLatencyMs + slack);
  });
});
