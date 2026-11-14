/**
 * Issue #20 — repeatable service-layer login timing harness.
 *
 * Compares two failure paths under comparable conditions:
 *   A) unknown email (dummy Argon2 verification + 401 INVALID_CREDENTIALS)
 *   B) registered email with wrong password (real Argon2 verification + 401)
 *
 * Method (designed to isolate the Argon2 signal from lockout/order noise):
 *   - Warm up both paths (default 10 iterations each, discarded).
 *   - Collect N interleaved samples per path (default 50), alternating the
 *     order within each pair (even pairs: unknown→known, odd pairs: known→unknown)
 *     to cancel first-sample and thermal-drift bias.
 *   - Reset the known test account (failedLoginAttempts=0, lockedUntil=null)
 *     OUTSIDE the timed interval before every known-sample, so the
 *     five-attempt lockout never contaminates the comparison. The reset is
 *     never timed; only `AuthService.login()` is timed.
 *   - Use the same wrong password string for both paths.
 *   - Assert every sample returns 401 INVALID_CREDENTIALS; any 423 or other
 *     error aborts the run (lockout contamination).
 *
 * Comparison criterion (defined BEFORE interpreting; see justification below):
 *   NO actionable enumeration signal iff
 *     |median(known) - median(unknown)| < 10 ms
 *     AND |p95(known) - p95(unknown)| < 20 ms
 *   Otherwise the method reports a POTENTIAL signal requiring investigation.
 *
 * Justification for the 10 ms / 20 ms thresholds:
 *   - Argon2id at m=19456,t=2,p=1 costs ~15–50 ms on test hardware (see warm
 *     samples). Removing the dummy verification would save that full cost on
 *     the unknown path, producing a median gap well above 10 ms. The negative
 *     control (dummy removed) must therefore exceed the threshold, proving the
 *     method can detect the signal it claims to rule out.
 *   - The known-wrong path additionally performs an in-memory user update plus
 *     an audit write, while the unknown path does not. In-memory those cost
 *     <1 ms; DB-backed they cost a few ms. Scheduling/GC jitter on a shared
 *     CI box is typically 1–5 ms. A <10 ms median gap is therefore consistent
 *     with overhead + noise, not with a missing Argon2 verification.
 *   - This is a SERVICE-LAYER measurement with the in-memory repository. It
 *     does not establish production (DB-backed/HTTP) indistinguishability:
 *     the known path's update+audit writes are real I/O in production, and
 *     HTTP sampling must respect the route's 10 req/min limit. Those are
 *     recorded as NOT MEASURED below.
 *
 * Usage:
 *   pnpm --filter @partspeddle/auth-service exec tsx scripts/measure-login-timing.ts [--samples 50] [--warmup 10]
 *
 * Output: human summary + JSON with environment, raw samples, median/p95/mean.
 */

import { performance } from 'node:perf_hooks';
import * as os from 'node:os';
import { AuthService, AuthServiceError } from '../src/services/auth-service';
import { createInMemoryRepository } from '../src/services/repository';

const UNKNOWN_EMAIL = 'ghost-unknown-20@example.com';
const KNOWN_EMAIL = 'buyer@example.com';
const KNOWN_PASSWORD = 'ValidPass123!';
const WRONG_PASSWORD = 'WrongPassword123!';

const MEDIAN_THRESHOLD_MS = 10;
const P95_THRESHOLD_MS = 20;

function parseArg(name: string, fallback: number): number {
  const idx = process.argv.indexOf(`--${name}`);
  if (idx >= 0 && process.argv[idx + 1]) {
    const value = Number(process.argv[idx + 1]);
    if (Number.isFinite(value) && value > 0) return Math.floor(value);
  }
  const env = process.env[name.toUpperCase()];
  if (env) {
    const value = Number(env);
    if (Number.isFinite(value) && value > 0) return Math.floor(value);
  }
  return fallback;
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return NaN;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  const next = sorted[base + 1] ?? sorted[base];
  return sorted[base] + rest * (next - sorted[base]);
}

function stats(samples: number[]) {
  const sorted = [...samples].sort((a, b) => a - b);
  const sum = samples.reduce((acc, value) => acc + value, 0);
  const mean = sum / samples.length;
  const variance = samples.reduce((acc, value) => acc + (value - mean) ** 2, 0) / samples.length;
  return {
    count: samples.length,
    min: sorted[0],
    max: sorted[sorted.length - 1],
    mean,
    stddev: Math.sqrt(variance),
    median: quantile(sorted, 0.5),
    p95: quantile(sorted, 0.95),
  };
}

async function main() {
  const SAMPLES = parseArg('samples', 50);
  const WARMUP = parseArg('warmup', 10);

  const silentLogger = {
    info: () => {},
    warn: () => {},
    error: () => {},
    debug: () => {},
    trace: () => {},
    fatal: () => {},
    child: () => silentLogger,
  } as never;

  const repo = createInMemoryRepository();
  const service = new AuthService(repo, silentLogger, {
    email: async (mail) => {
      repo._raw.emails.push(mail);
    },
    jwtSecret: 'test-secret-that-is-at-least-32-chars-long',
  });

  await service.registerBuyer(
    {
      email: KNOWN_EMAIL,
      password: KNOWN_PASSWORD,
      firstName: 'Timing',
      lastName: 'Harness',
      country: 'US',
      preferredLang: 'EN',
      acceptTerms: true,
    },
    {},
  );
  const knownUser = repo._raw.users.get(KNOWN_EMAIL)!;
  knownUser.emailVerified = true;
  knownUser.emailVerifiedAt = new Date();

  const resetKnownUserOutsideTimedInterval = () => {
    // Must run BEFORE performance.now() starts; never inside the timed region.
    knownUser.failedLoginAttempts = 0;
    knownUser.lockedUntil = null;
  };

  const timeLogin = async (email: string, password: string): Promise<number> => {
    const start = performance.now();
    try {
      await service.login({ email, password }, {});
      throw new Error(`login unexpectedly succeeded for ${email}`);
    } catch (error) {
      const end = performance.now();
      if (!(error instanceof AuthServiceError)) throw error;
      if (error.code !== 'INVALID_CREDENTIALS' || error.status !== 401) {
        throw new Error(
          `contaminated sample for ${email}: got ${error.code}/${error.status} (${error.message}); expected INVALID_CREDENTIALS/401. ` +
            `This indicates lockout or unexpected behavior — aborting rather than mixing states.`,
        );
      }
      return end - start;
    }
  };

  // Warmup (discarded): ensures JIT/Argon2 threads are warm for both paths.
  for (let i = 0; i < WARMUP; i++) {
    resetKnownUserOutsideTimedInterval();
    await timeLogin(UNKNOWN_EMAIL, WRONG_PASSWORD);
    resetKnownUserOutsideTimedInterval();
    const duration = await timeLogin(KNOWN_EMAIL, WRONG_PASSWORD);
    void duration;
    // Known path increments the counter inside the timed call; verify and reset.
    if (knownUser.failedLoginAttempts !== 1 || knownUser.lockedUntil !== null) {
      throw new Error('warmup contaminated: lockout state unexpected');
    }
    resetKnownUserOutsideTimedInterval();
  }

  const unknownSamples: number[] = [];
  const knownSamples: number[] = [];

  for (let i = 0; i < SAMPLES; i++) {
    const unknownFirst = i % 2 === 0;
    if (unknownFirst) {
      unknownSamples.push(await timeLogin(UNKNOWN_EMAIL, WRONG_PASSWORD));
      resetKnownUserOutsideTimedInterval();
      knownSamples.push(await timeLogin(KNOWN_EMAIL, WRONG_PASSWORD));
      if (knownUser.failedLoginAttempts !== 1 || knownUser.lockedUntil !== null) {
        throw new Error(`known sample ${i} contaminated lockout state`);
      }
    } else {
      resetKnownUserOutsideTimedInterval();
      knownSamples.push(await timeLogin(KNOWN_EMAIL, WRONG_PASSWORD));
      if (knownUser.failedLoginAttempts !== 1 || knownUser.lockedUntil !== null) {
        throw new Error(`known sample ${i} contaminated lockout state`);
      }
      unknownSamples.push(await timeLogin(UNKNOWN_EMAIL, WRONG_PASSWORD));
    }
  }

  const unknownStats = stats(unknownSamples);
  const knownStats = stats(knownSamples);
  const medianDelta = knownStats.median - unknownStats.median;
  const p95Delta = knownStats.p95 - unknownStats.p95;
  const noSignal =
    Math.abs(medianDelta) < MEDIAN_THRESHOLD_MS && Math.abs(p95Delta) < P95_THRESHOLD_MS;

  const cpus = os.cpus();
  const result = {
    issue: 20,
    layer: 'service (AuthService.login + in-memory repository)',
    criterion: {
      medianThresholdMs: MEDIAN_THRESHOLD_MS,
      p95ThresholdMs: P95_THRESHOLD_MS,
      rule: '|median(known)-median(unknown)| < 10ms AND |p95(known)-p95(unknown)| < 20ms => NO_SIGNAL',
    },
    verdict: noSignal ? 'NO_SIGNAL' : 'POTENTIAL_SIGNAL',
    samplesPerPath: SAMPLES,
    warmupPerPath: WARMUP,
    interleaving: 'paired, alternating order per pair (even: unknown→known, odd: known→unknown)',
    passwords: {
      unknownPath: 'WRONG_PASSWORD (same string)',
      knownPath: 'WRONG_PASSWORD (same string)',
    },
    lockoutControl:
      'reset failedLoginAttempts/lockedUntil outside timed interval before every known sample; abort on non-401',
    environment: {
      node: process.version,
      platform: `${os.platform()} ${os.release()} ${os.arch()}`,
      cpuModel: cpus[0]?.model ?? 'unknown',
      cpuCount: cpus.length,
      totalMemMB: Math.round(os.totalmem() / 1024 / 1024),
      timestamp: new Date().toISOString(),
    },
    unknown: { ...unknownStats, rawMs: unknownSamples },
    knownWrongPassword: { ...knownStats, rawMs: knownSamples },
    deltasMs: { medianKnownMinusUnknown: medianDelta, p95KnownMinusUnknown: p95Delta },
    notMeasured: [
      'DB-backed timing (Prisma/Postgres): known path performs updateUser + writeAuditLog; unknown path does not. Service-layer in-memory overhead (<1ms) understates production write cost.',
      'HTTP timing via POST /api/v1/auth/login: must respect 10 req/min rate limit; not sampled here.',
      'Deployed behavior, TLS/network jitter, and concurrent load.',
      'Locked-account (423) timing: intentionally distinguishable and out of scope.',
    ],
  };

  const format = (value: number) => value.toFixed(2);
  console.log(
    `Issue #20 service-layer timing — ${SAMPLES} interleaved samples/path (warmup ${WARMUP}/path)`,
  );
  console.log(
    `Environment: Node ${process.version} ${os.platform()}/${os.arch()} ${cpus[0]?.model ?? ''} x${cpus.length}`,
  );
  console.log(
    `Unknown email:      median ${format(unknownStats.median)} ms  p95 ${format(unknownStats.p95)} ms  mean ${format(unknownStats.mean)} ms  min ${format(unknownStats.min)} ms  max ${format(unknownStats.max)} ms`,
  );
  console.log(
    `Known wrong pw:     median ${format(knownStats.median)} ms  p95 ${format(knownStats.p95)} ms  mean ${format(knownStats.mean)} ms  min ${format(knownStats.min)} ms  max ${format(knownStats.max)} ms`,
  );
  console.log(
    `Delta (known-unknown): median ${format(medianDelta)} ms  p95 ${format(p95Delta)} ms`,
  );
  console.log(
    `Criterion: |median delta| < ${MEDIAN_THRESHOLD_MS}ms AND |p95 delta| < ${P95_THRESHOLD_MS}ms => NO_SIGNAL`,
  );
  console.log(`Verdict: ${result.verdict}`);
  console.log(`---json---`);
  console.log(JSON.stringify(result));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
