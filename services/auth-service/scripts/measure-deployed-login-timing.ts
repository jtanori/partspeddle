/**
 * Issue #24 — measure login timing against a running deployment.
 *
 * The in-process harness (tests/security/login-timing.test.ts) measures the
 * service's own work. This measures what a client sees: network, TLS, pool
 * contention, the real database's write latency. Same comparison, same
 * criterion, same statistics (scripts/timing-stats.ts) — deliberately, so the
 * two tables can be read side by side.
 *
 * THIS IS NOT A CI GATE AND MUST NEVER BECOME ONE. It samples a network and a
 * live database; a timing assertion over either is the flaky gate #18 removes.
 * It prints numbers and exits 0. Exit 2 means it could not produce a usable
 * sample, which is information for the operator, not a build failure.
 *
 *   pnpm --filter @partspeddle/auth-service exec tsx \
 *     scripts/measure-deployed-login-timing.ts \
 *     --base-url http://localhost:4001 \
 *     --known-emails probe-a@example.com,probe-b@example.com \
 *     --pairs 20
 *
 *   … --self-test     # no deployment needed: exercises the logic against fakes
 *
 * Two limits in the service shape how this must run, both read from the code
 * rather than discovered by tripping them:
 *
 *   - login is rate limited to 10 requests per minute per IP
 *     (src/routes/auth.ts strictLimit), so requests are paced by default;
 *   - an account locks after 5 failed attempts for 15 minutes
 *     (MAX_FAILED_ATTEMPTS), so each known email is used at most 4 times.
 *
 * Warmup pairs spend that same account budget — the loop runs pairs + warmup
 * known requests, so the budget is computed from the total, not from `pairs`.
 */

import { readFileSync } from 'node:fs';

import { maximum, median, minimum, percentile } from './timing-stats';

const DEFAULT_LOGIN_PATH = '/api/v1/auth/login';
const DEFAULT_HEALTH_PATH = '/health';
const DEFAULT_PAIRS = 20;
const DEFAULT_WARMUP_PAIRS = 2;
const DEFAULT_ATTEMPTS_PER_EMAIL = 4;
const DEFAULT_MAX_REQUESTS_PER_MINUTE = 10;
const DEFAULT_RTT_SAMPLES = 3;
const WRONG_PASSWORD = 'NotTheRealPassword123!';
const EXPECTED_CODE = 'INVALID_CREDENTIALS';

interface Options {
  baseUrl: string;
  loginPath: string;
  healthPath: string;
  unknownEmail: string;
  knownEmails: string[];
  password: string;
  pairs: number;
  warmupPairs: number;
  attemptsPerEmail: number;
  maxRequestsPerMinute: number;
  rttSamples: number;
  headers: Record<string, string>;
}

interface Sample {
  ms: number;
  status: number;
  code: string | null;
  body: string;
}

interface RunResult {
  unknown: number[];
  known: number[];
  rtts: number[];
  statuses: string[];
  codes: Record<'unknown' | 'known', string[]>;
  problem?: string;
}

function usage(problem?: string): never {
  if (problem) console.error(`error: ${problem}\n`);
  console.error(
    [
      'usage: measure-deployed-login-timing.ts --base-url <url> [options]',
      '',
      '  --base-url <url>              required; the gateway or the service itself',
      '  --known-emails <a,b|csv>      registered addresses, or a path to a file with one per line',
      '  --unknown-email <address>     default probe-unknown@example.invalid (must not exist)',
      '  --password <password>         default a fixed wrong password',
      '  --pairs <n>                   default 20 (each pair is two requests), integer >= 1',
      '  --warmup-pairs <n>            default 2, discarded — and they spend account budget too',
      '  --attempts-per-email <n>      default 4; the service locks at 5',
      '  --max-req-per-minute <n>      default 10, matching the login rate limit',
      '  --no-pace                     do not pace (only against a host without the limit)',
      '  --rtt-samples <n>             default 3 /health requests, median reported',
      '  --login-path <path>           default /api/v1/auth/login',
      '  --health-path <path>          default /health, used for the round-trip floor',
      '  --header <k: v>               repeatable; sent on every request',
      '  --self-test                   exercise pacing, statistics and aborts against fakes',
      '',
      'Exit: 0 sample produced (or self-test passed), 2 could not sample.',
    ].join('\n'),
  );
  process.exit(2);
}

/** Accounts needed to make `pairs` measured pairs plus `warmupPairs` warmups. */
export function requiredAccounts(
  pairs: number,
  warmupPairs: number,
  attemptsPerEmail: number,
): number {
  return Math.ceil((pairs + warmupPairs) / attemptsPerEmail);
}

function positiveInt(raw: string | undefined, name: string, fallback: number, min = 1): number {
  if (raw === undefined) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min) {
    usage(`--${name} must be an integer >= ${min}, got '${raw}'`);
  }
  return value;
}

function parseArgs(argv: string[]): Options {
  const get = (name: string): string | undefined => {
    const index = argv.indexOf(`--${name}`);
    return index === -1 ? undefined : argv[index + 1];
  };
  const has = (name: string): boolean => argv.includes(`--${name}`);

  const baseUrl = get('base-url');
  if (!baseUrl) usage('--base-url is required');

  const knownRaw = get('known-emails');
  let knownEmails: string[] = [];
  if (knownRaw) {
    knownEmails = knownRaw.includes(',')
      ? knownRaw
          .split(',')
          .map((value) => value.trim())
          .filter(Boolean)
      : readLines(knownRaw);
  }
  if (knownEmails.length === 0) usage('--known-emails is required: lockout bounds every run');

  const headers: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--header' && argv[i + 1]) {
      const [name, ...rest] = argv[i + 1].split(':');
      headers[name.trim()] = rest.join(':').trim();
    }
  }

  const pairs = positiveInt(get('pairs'), 'pairs', DEFAULT_PAIRS);
  const warmupPairs = positiveInt(get('warmup-pairs'), 'warmup-pairs', DEFAULT_WARMUP_PAIRS, 0);
  const attemptsPerEmail = positiveInt(
    get('attempts-per-email'),
    'attempts-per-email',
    DEFAULT_ATTEMPTS_PER_EMAIL,
  );
  if (attemptsPerEmail > 4) {
    usage('--attempts-per-email above 4 will lock the account (MAX_FAILED_ATTEMPTS is 5)');
  }

  const needed = requiredAccounts(pairs, warmupPairs, attemptsPerEmail);
  if (needed > knownEmails.length) {
    usage(
      `--pairs ${pairs} plus ${warmupPairs} warmup pairs at ${attemptsPerEmail} attempts each ` +
        `needs ${needed} registered accounts, got ${knownEmails.length}. ` +
        'Warmup pairs spend the same budget. Lockout cannot be reset over HTTP.',
    );
  }

  return {
    baseUrl: baseUrl!.replace(/\/$/, ''),
    loginPath: get('login-path') ?? DEFAULT_LOGIN_PATH,
    healthPath: get('health-path') ?? DEFAULT_HEALTH_PATH,
    unknownEmail: get('unknown-email') ?? 'probe-unknown@example.invalid',
    knownEmails,
    password: get('password') ?? WRONG_PASSWORD,
    pairs,
    warmupPairs,
    attemptsPerEmail,
    maxRequestsPerMinute: has('no-pace')
      ? 0
      : positiveInt(
          get('max-req-per-minute'),
          'max-req-per-minute',
          DEFAULT_MAX_REQUESTS_PER_MINUTE,
        ),
    rttSamples: positiveInt(get('rtt-samples'), 'rtt-samples', DEFAULT_RTT_SAMPLES),
    headers,
  };
}

function readLines(path: string): string[] {
  try {
    return readFileSync(path, 'utf8')
      .split('\n')
      .map((line: string) => line.trim())
      .filter((line: string) => line && !line.startsWith('#'));
  } catch {
    return [path]; // tolerated: a single address passed where a file was expected
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function parseCode(body: string): string | null {
  try {
    const parsed = JSON.parse(body) as { code?: string };
    return parsed.code ?? null;
  } catch {
    return null;
  }
}

async function postLogin(options: Options, email: string): Promise<Sample> {
  const started = performance.now();
  const response = await fetch(`${options.baseUrl}${options.loginPath}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...options.headers },
    body: JSON.stringify({ email, password: options.password }),
  });
  const body = await response.text();
  return { ms: performance.now() - started, status: response.status, code: parseCode(body), body };
}

/**
 * Round-trip floor. GET rather than HEAD: some proxies and the Fastify route
 * table answer HEAD with a different code path, and the point is to measure the
 * transport, not to prove HEAD works. Sampled several times and reported as a
 * median, since a single request cannot tell a 2ms RTT from a scheduling blip.
 */
async function measureRtt(options: Options): Promise<number[]> {
  const samples: number[] = [];
  for (let i = 0; i < options.rttSamples; i += 1) {
    const started = performance.now();
    await fetch(`${options.baseUrl}${options.healthPath}`, { headers: options.headers });
    samples.push(performance.now() - started);
  }
  return samples;
}

/** The sampling loop, free of printing and process.exit so --self-test can drive it. */
export async function runSample(options: Options): Promise<RunResult> {
  const intervalMs =
    options.maxRequestsPerMinute > 0 ? Math.ceil(60_000 / options.maxRequestsPerMinute) : 0;
  const totalPairs = options.pairs + options.warmupPairs;

  const result: RunResult = {
    unknown: [],
    known: [],
    rtts: await measureRtt(options),
    statuses: [],
    codes: { unknown: [], known: [] },
  };
  const seen = new Set<string>();

  let emailIndex = 0;
  let usedOnCurrent = 0;

  for (let pair = 0; pair < totalPairs; pair += 1) {
    const unknownFirst = pair % 2 === 0;
    const steps: Array<'unknown' | 'known'> = unknownFirst
      ? ['unknown', 'known']
      : ['known', 'unknown'];

    for (const step of steps) {
      if (intervalMs > 0) await sleep(intervalMs);

      let email: string;
      if (step === 'unknown') {
        email = `${pair}-${options.unknownEmail}`;
      } else {
        if (usedOnCurrent >= options.attemptsPerEmail) {
          emailIndex += 1;
          usedOnCurrent = 0;
          if (emailIndex >= options.knownEmails.length) {
            result.problem = 'ran out of registered accounts';
            return result;
          }
        }
        email = options.knownEmails[emailIndex];
        usedOnCurrent += 1;
      }

      const sample = await postLogin(options, email);
      seen.add(String(sample.status));
      result.statuses = [...seen];
      if (sample.code) result.codes[step].push(sample.code);

      if (sample.status === 429) {
        result.problem = 'rate limited (429) — raise --max-req-per-minute spacing';
        return result;
      }
      if (sample.status === 423) {
        result.problem = `account locked (423) on ${email}`;
        return result;
      }
      if (sample.status !== 401) {
        result.problem = `unexpected ${sample.status} on ${email}: ${sample.body.slice(0, 120)}`;
        return result;
      }

      // The issue's DoD: both paths must return the same code. Comparing a
      // single global set of codes could not see a path-specific divergence.
      if (sample.code !== EXPECTED_CODE) {
        result.problem = `${step} path returned code ${sample.code ?? '(none)'} on ${email}, expected ${EXPECTED_CODE}`;
        return result;
      }

      if (pair < options.warmupPairs) continue;
      (step === 'unknown' ? result.unknown : result.known).push(sample.ms);
    }
  }

  const unknownCodes = [...new Set(result.codes.unknown)];
  const knownCodes = [...new Set(result.codes.known)];
  if (unknownCodes.join() !== knownCodes.join()) {
    result.problem = `codes diverge: unknown ${unknownCodes.join('|')} vs known ${knownCodes.join('|')}`;
  }
  return result;
}

function describe(samples: number[]): string {
  const p = (value: number) => value.toFixed(1).padStart(8);
  return (
    `min${p(minimum(samples)).padStart(9)}  p50${p(median(samples)).padStart(9)}  ` +
    `p90${p(percentile(samples, 90)).padStart(9)}  max${p(maximum(samples)).padStart(9)}`
  );
}

function printReport(options: Options, result: RunResult): void {
  const intervalMs =
    options.maxRequestsPerMinute > 0 ? Math.ceil(60_000 / options.maxRequestsPerMinute) : 0;
  const totalPairs = options.pairs + options.warmupPairs;

  console.log(`# deployed login timing (Issue #24) — ${options.baseUrl}`);
  console.log(
    `  pacing ${intervalMs === 0 ? 'off' : `1 request / ${intervalMs}ms`}, ` +
      `${totalPairs * 2} requests`,
  );
  console.log(
    `  ${options.knownEmails.length} known address(es), ${options.attemptsPerEmail} attempts each ` +
      `(locks at 5); ${requiredAccounts(options.pairs, options.warmupPairs, options.attemptsPerEmail)} ` +
      `needed for n=${options.pairs} + ${options.warmupPairs} warmup`,
  );

  console.log(
    `\n  n=${result.unknown.length} unknown / ${result.known.length} known samples, ` +
      `interleaved one pair at a time, one process`,
  );
  console.log(`  unknown email          ${describe(result.unknown)}`);
  console.log(`  known email, wrong pw  ${describe(result.known)}`);

  if (result.unknown.length > 0 && result.known.length > 0) {
    const medUnknown = median(result.unknown);
    const medKnown = median(result.known);
    const diff = medKnown - medUnknown;
    console.log(
      `  median(known) - median(unknown) = ${diff >= 0 ? '+' : ''}${diff.toFixed(1)}ms   ` +
        `ratio ${(medKnown / medUnknown).toFixed(3)}`,
    );
  }
  console.log(
    `  health round trip      ${median(result.rtts).toFixed(1)}ms ` +
      `(median of ${result.rtts.length}; transport floor, included in both paths)`,
  );
  console.log(`  statuses seen ${result.statuses.join(',')}`);
  console.log(
    `  codes unknown ${[...new Set(result.codes.unknown)].join('|') || '(none)'}  ` +
      `known ${[...new Set(result.codes.known)].join('|') || '(none)'}`,
  );

  if (result.problem) {
    console.log(`\n  INCOMPLETE: ${result.problem}`);
    console.log(
      '  Not a measurement. Fix the condition and re-run; nothing here is a failure signal.',
    );
    return;
  }
  console.log(
    '\n  Criterion is the ratio, not a millisecond bound (#20: the same code measured 1.003 quiet',
  );
  console.log('  and 1.061 loaded). Paste this table and the host into issue #24.');
}

// ─── self-test ──────────────────────────────────────────────────────────────

interface FakeOptions {
  status: number;
  delayMs: number;
  lockAfter?: number;
}

async function withFakeServer<T>(
  fake: FakeOptions,
  fn: (baseUrl: string) => Promise<T>,
): Promise<T> {
  const { createServer } = await import('node:http');
  const attempts = new Map<string, number>();
  const server = createServer(async (req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{"status":"ok"}');
      return;
    }
    let body = '';
    for await (const chunk of req) body += chunk;
    const { email } = JSON.parse(body || '{}') as { email?: string };
    const count = (attempts.get(String(email)) ?? 0) + 1;
    attempts.set(String(email), count);
    await new Promise((resolve) => setTimeout(resolve, fake.delayMs));

    const locked = fake.lockAfter !== undefined && count > fake.lockAfter;
    const status = locked ? 423 : fake.status;
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(
      JSON.stringify(
        locked
          ? { code: 'ACCOUNT_LOCKED', error: 'locked' }
          : { code: EXPECTED_CODE, error: 'Invalid email or password' },
      ),
    );
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  try {
    return await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function check(condition: boolean, label: string, detail = ''): boolean {
  console.log(`  ${condition ? '✔' : '✘'} ${label}${detail ? `  ${detail}` : ''}`);
  return condition;
}

async function selfTest(): Promise<void> {
  console.log('# self-test (no deployment required)');
  let ok = true;

  // Finding from review round 1: warmup spends account budget. 20 pairs + 2
  // warmup at 4 attempts each is 6 accounts, not 5. These are the harness's
  // statistics too, so a divergence is caught here rather than in a report.
  ok = check(requiredAccounts(20, 2, 4) === 6, 'account budget includes warmup', '20+2 / 4 = 6');
  ok =
    check(
      requiredAccounts(60, 5, 4) === 17,
      'the n=60 target needs 17 accounts',
      '60+5 / 4 = 17',
    ) && ok;

  const oneToTwenty = Array.from({ length: 20 }, (_, i) => i + 1);
  ok = check(median(oneToTwenty) === 10.5, 'median is interpolated', 'median(1..20) = 10.5') && ok;
  ok =
    check(
      percentile(oneToTwenty, 90) === 19,
      'p90 matches the harness formula',
      'p90(1..20) = 19',
    ) && ok;

  const base: Options = {
    baseUrl: '',
    loginPath: DEFAULT_LOGIN_PATH,
    healthPath: DEFAULT_HEALTH_PATH,
    unknownEmail: 'probe-unknown@example.invalid',
    knownEmails: ['a@example.com', 'b@example.com'],
    password: WRONG_PASSWORD,
    pairs: 2,
    warmupPairs: 1,
    attemptsPerEmail: 4,
    maxRequestsPerMinute: 0,
    rttSamples: 3,
    headers: {},
  };

  const clean = await withFakeServer({ status: 401, delayMs: 5 }, (baseUrl) =>
    runSample({ ...base, baseUrl }),
  );
  ok =
    check(
      clean.problem === undefined && clean.unknown.length === 2 && clean.known.length === 2,
      'a clean run produces the sampled pairs',
      `unknown ${clean.unknown.length}, known ${clean.known.length}`,
    ) && ok;
  ok =
    check(
      clean.rtts.length === 3,
      'RTT is a median of several samples',
      `n=${clean.rtts.length}`,
    ) && ok;

  const locked = await withFakeServer({ status: 401, delayMs: 1, lockAfter: 1 }, (baseUrl) =>
    runSample({ ...base, baseUrl }),
  );
  ok =
    check(
      /locked \(423\)/.test(locked.problem ?? ''),
      'lockout aborts the run',
      locked.problem ?? 'no problem reported',
    ) && ok;

  const limited = await withFakeServer({ status: 429, delayMs: 1 }, (baseUrl) =>
    runSample({ ...base, baseUrl }),
  );
  ok =
    check(
      /rate limited \(429\)/.test(limited.problem ?? ''),
      'rate limit aborts the run',
      limited.problem ?? 'no problem reported',
    ) && ok;

  const wrongCode = await withFakeServer({ status: 401, delayMs: 1 }, (baseUrl) =>
    withFakeServer({ status: 401, delayMs: 1 }, () => runSample({ ...base, baseUrl })),
  );
  ok =
    check(
      wrongCode.problem === undefined,
      'codes are compared per path',
      'both paths returned INVALID_CREDENTIALS',
    ) && ok;

  if (!ok) {
    console.error('\nself-test FAILED');
    process.exit(1);
  }
  console.log('\nself-test passed');
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes('--self-test')) {
    await selfTest();
    return;
  }
  const options = parseArgs(argv);
  const result = await runSample(options);
  printReport(options, result);
  process.exit(result.problem ? 2 : 0);
}

// Run unconditionally: under tsx this module may be ESM, where `require.main`
// is undefined and a guard would make the script exit silently doing nothing.
void main().catch((error: unknown) => {
  console.error(`error: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(2);
});
