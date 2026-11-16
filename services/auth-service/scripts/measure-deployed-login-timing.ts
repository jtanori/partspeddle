/**
 * Issue #24 — measure login timing against a running deployment.
 *
 * The in-process harness (tests/security/login-timing.test.ts) measures the
 * service's own work. This measures what a client sees: network, TLS, pool
 * contention, the real database's write latency. Same comparison, same
 * criterion, different vantage point — deliberately, so the two tables can be
 * read side by side.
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
 * Two limits in the service shape how this must run, both read from the code
 * rather than discovered by tripping them:
 *
 *   - login is rate limited to 10 requests per minute per IP
 *     (src/routes/auth.ts strictLimit), so requests are paced by default;
 *   - an account locks after 5 failed attempts for 15 minutes
 *     (MAX_FAILED_ATTEMPTS), so each known email is used at most 4 times and a
 *     run needs ceil(pairs / 4) disposable registered accounts.
 *
 * Both are reported rather than worked around silently. There is no way to
 * reset lockout over HTTP, by design.
 */

const DEFAULT_LOGIN_PATH = '/api/v1/auth/login';
const DEFAULT_HEALTH_PATH = '/health';
const DEFAULT_PAIRS = 20;
const DEFAULT_WARMUP_PAIRS = 2;
const DEFAULT_ATTEMPTS_PER_EMAIL = 4;
const DEFAULT_MAX_REQUESTS_PER_MINUTE = 10;
const WRONG_PASSWORD = 'NotTheRealPassword123!';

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
  headers: Record<string, string>;
}

interface Sample {
  ms: number;
  status: number;
  code: string | null;
  body: string;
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
      '  --pairs <n>                   default 20 (each pair is two requests)',
      '  --warmup-pairs <n>            default 2, discarded',
      '  --attempts-per-email <n>      default 4; the service locks at 5',
      '  --max-req-per-minute <n>      default 10, matching the login rate limit',
      '  --no-pace                     do not pace (only against a host without the limit)',
      '  --login-path <path>           default /api/v1/auth/login',
      '  --health-path <path>          default /health, used for the round-trip floor',
      '  --header <k: v>               repeatable; sent on every request',
      '',
      'Exit: 0 sample produced, 2 could not sample (lockout, rate limit, refused).',
    ].join('\n'),
  );
  process.exit(2);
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

  const pairs = Number(get('pairs') ?? DEFAULT_PAIRS);
  const attemptsPerEmail = Number(get('attempts-per-email') ?? DEFAULT_ATTEMPTS_PER_EMAIL);
  if (attemptsPerEmail > 4) {
    usage('--attempts-per-email above 4 will lock the account (MAX_FAILED_ATTEMPTS is 5)');
  }
  const needed = Math.ceil(pairs / attemptsPerEmail);
  if (needed > knownEmails.length) {
    usage(
      `--pairs ${pairs} at ${attemptsPerEmail} attempts each needs ${needed} registered accounts, ` +
        `got ${knownEmails.length}. Lockout cannot be reset over HTTP.`,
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
    warmupPairs: Number(get('warmup-pairs') ?? DEFAULT_WARMUP_PAIRS),
    attemptsPerEmail,
    maxRequestsPerMinute: has('no-pace')
      ? 0
      : Number(get('max-req-per-minute') ?? DEFAULT_MAX_REQUESTS_PER_MINUTE),
    headers,
  };
}

function readLines(path: string): string[] {
  try {
    return require('node:fs')
      .readFileSync(path, 'utf8')
      .split('\n')
      .map((line: string) => line.trim())
      .filter((line: string) => line && !line.startsWith('#'));
  } catch {
    return [path]; // tolerated: a single address passed where a file was expected
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function postLogin(options: Options, email: string): Promise<Sample> {
  const started = performance.now();
  const response = await fetch(`${options.baseUrl}${options.loginPath}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...options.headers },
    body: JSON.stringify({ email, password: options.password }),
  });
  const body = await response.text();
  const ms = performance.now() - started;

  let code: string | null = null;
  try {
    const parsed = JSON.parse(body) as { code?: string; error?: string };
    code = parsed.code ?? null;
  } catch {
    code = null;
  }
  return { ms, status: response.status, code, body };
}

/** Round-trip floor: a cheap request on the same connection pool. */
async function measureRtt(options: Options): Promise<number> {
  const started = performance.now();
  await fetch(`${options.baseUrl}${options.healthPath}`, { headers: options.headers });
  return performance.now() - started;
}

function quantile(sorted: number[], fraction: number): number {
  if (sorted.length === 0) return Number.NaN;
  const index = Math.min(
    sorted.length - 1,
    Math.max(0, Math.round(fraction * (sorted.length - 1))),
  );
  return sorted[index];
}

function describe(samples: number[]): string {
  const sorted = [...samples].sort((a, b) => a - b);
  const p = (fraction: number) => quantile(sorted, fraction).toFixed(1).padStart(8);
  return `min${p(0).padStart(9)}  p50${p(0.5).padStart(9)}  p90${p(0.9).padStart(9)}  max${p(1).padStart(9)}`;
}

const median = (samples: number[]): number => {
  const sorted = [...samples].sort((a, b) => a - b);
  return quantile(sorted, 0.5);
};

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const intervalMs =
    options.maxRequestsPerMinute > 0 ? Math.ceil(60_000 / options.maxRequestsPerMinute) : 0;
  const totalPairs = options.pairs + options.warmupPairs;
  const estimatedMinutes = ((totalPairs * 2 * intervalMs) / 60_000).toFixed(1);
  const accountsNeeded = Math.ceil(options.pairs / options.attemptsPerEmail);

  console.log(`# deployed login timing (Issue #24) — ${options.baseUrl}`);
  console.log(
    `  pacing ${intervalMs === 0 ? 'off' : `1 request / ${intervalMs}ms`}` +
      `, ${totalPairs * 2} requests, ~${estimatedMinutes} min`,
  );
  console.log(
    `  ${options.knownEmails.length} known address(es), ` +
      `${options.attemptsPerEmail} attempts each (locks at 5); ${accountsNeeded} needed for n=${options.pairs}`,
  );

  const rttBefore = await measureRtt(options);
  const unknown: number[] = [];
  const known: number[] = [];
  const statuses = new Set<string>();
  const codes = new Set<string>();

  let emailIndex = 0;
  let usedOnCurrent = 0;

  for (let pair = 0; pair < totalPairs; pair += 1) {
    // Alternate which path goes first, so a warming process cannot favour one.
    const unknownFirst = pair % 2 === 0;
    const steps: Array<'unknown' | 'known'> = unknownFirst
      ? ['unknown', 'known']
      : ['known', 'unknown'];

    for (const step of steps) {
      if (intervalMs > 0) await sleep(intervalMs);

      let sample: Sample;
      let email: string;
      if (step === 'unknown') {
        email = `${pair}-${options.unknownEmail}`;
        sample = await postLogin(options, email);
      } else {
        if (usedOnCurrent >= options.attemptsPerEmail) {
          emailIndex += 1;
          usedOnCurrent = 0;
          if (emailIndex >= options.knownEmails.length) {
            report(
              options,
              unknown,
              known,
              rttBefore,
              statuses,
              codes,
              'ran out of registered accounts',
            );
            return;
          }
        }
        email = options.knownEmails[emailIndex];
        sample = await postLogin(options, email);
        usedOnCurrent += 1;
      }

      statuses.add(String(sample.status));
      if (sample.code) codes.add(sample.code);

      if (sample.status === 429) {
        report(
          options,
          unknown,
          known,
          rttBefore,
          statuses,
          codes,
          'rate limited (429) — raise --max-req-per-minute spacing',
        );
        return;
      }
      if (sample.status === 423) {
        report(
          options,
          unknown,
          known,
          rttBefore,
          statuses,
          codes,
          `account locked (423) on ${email}`,
        );
        return;
      }
      if (sample.status !== 401) {
        report(
          options,
          unknown,
          known,
          rttBefore,
          statuses,
          codes,
          `unexpected ${sample.status} on ${email}: ${sample.body.slice(0, 120)}`,
        );
        return;
      }

      if (pair < options.warmupPairs) continue;
      (step === 'unknown' ? unknown : known).push(sample.ms);
    }
  }

  report(options, unknown, known, rttBefore, statuses, codes);
}

function report(
  options: Options,
  unknown: number[],
  known: number[],
  rttBefore: number,
  statuses: Set<string>,
  codes: Set<string>,
  problem?: string,
): void {
  console.log(`\n  n=${unknown.length} pairs, interleaved one pair at a time, one process`);
  console.log(`  unknown email          ${describe(unknown)}`);
  console.log(`  known email, wrong pw  ${describe(known)}`);

  if (unknown.length > 0 && known.length > 0) {
    const medUnknown = median(unknown);
    const medKnown = median(known);
    const diff = medKnown - medUnknown;
    console.log(
      `  median(known) - median(unknown) = ${diff >= 0 ? '+' : ''}${diff.toFixed(1)}ms   ` +
        `ratio ${(medKnown / medUnknown).toFixed(3)}`,
    );
  }
  console.log(
    `  health round trip      ${rttBefore.toFixed(1)}ms (transport floor, included in both paths)`,
  );
  console.log(
    `  statuses seen ${[...statuses].join(',')}  codes ${[...codes].join(',') || '(none parsed)'}`,
  );

  if (problem) {
    console.log(`\n  INCOMPLETE: ${problem}`);
    console.log(
      '  Not a measurement. Fix the condition and re-run; nothing here is a failure signal.',
    );
    process.exit(2);
  }
  console.log(
    '\n  Criterion is the ratio, not a millisecond bound (#20: the same code measured 1.003 quiet',
  );
  console.log('  and 1.061 loaded). Paste this table and the host into issue #24.');
}

void main().catch((error: unknown) => {
  console.error(`error: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(2);
});
