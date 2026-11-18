/**
 * Shared harness for the Testcontainers suites.
 *
 * Everything here runs against a real `postgres:16-alpine` with the **committed**
 * migrations applied — the same path a new developer takes. The claims under test
 * are runtime claims that a stub cannot refuse: that `$transaction` accepts the
 * callback shape `PrismaAuthRepository` hands it, that a missing row surfaces as
 * `P2025`, and that `preferredLang` is a `User` column while the rest are
 * `BuyerProfile` columns.
 *
 * Docker is unavailable in some environments, so callers gate on
 * `describe.skipIf(!RUN_INTEGRATION)`. A skipped suite proves nothing: where it
 * ran has to be recorded, not assumed (docs/LESSONS.md, L-0004).
 *
 * Every phase logs before it blocks. The first version of this file hung in
 * `beforeAll` for two minutes with no output, which told the reader nothing about
 * whether it was pulling an image, waiting for the daemon, or applying
 * migrations — a silent wait is indistinguishable from a slow one.
 */
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { execSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';

export const RUN_INTEGRATION = process.env.RUN_INTEGRATION === '1';

/** Docker may be pulling the image for the first time. */
export const HOOK_TIMEOUT_MS = 300_000;
const CONTAINER_STARTUP_MS = 180_000;

/** Absolute path to `packages/db`, resolved from this file rather than `process.cwd()`. */
const DB_PACKAGE = fileURLToPath(new URL('../../../../packages/db', import.meta.url));

export interface Harness {
  app: FastifyInstance;
  container: StartedPostgreSqlContainer;
}

let phaseStartedAt = Date.now();

function phase(message: string): void {
  console.log(`[harness] ${message}`);
  phaseStartedAt = Date.now();
}

function done(suffix = ''): void {
  console.log(`[harness]   ok after ${Date.now() - phaseStartedAt}ms${suffix}`);
}

export async function startHarness(): Promise<Harness> {
  // Advisory only. `docker info` can be slow on a Desktop install that is busy,
  // and a probe that turns a 20s response into "Docker is not running" sends the
  // reader after the wrong problem — which it did. A timeout here means nothing;
  // only a missing CLI or a fast non-zero exit is worth failing on.
  phase('docker: is the daemon reachable? (advisory)');
  const probe = spawnSync('docker', ['info'], { stdio: 'ignore', timeout: 5_000 });
  if (probe.error && (probe.error as NodeJS.ErrnoException).code === 'ENOENT') {
    throw new Error(
      'The `docker` CLI is not on PATH, so the integration suite cannot run. Install Docker, ' +
        'or unset RUN_INTEGRATION to skip these suites on purpose.',
    );
  }
  if (probe.status === 0) {
    done();
  } else {
    console.log(
      `[harness]   inconclusive (status ${probe.status ?? 'timeout'}) — continuing; ` +
        'if the container cannot start, its own error says why',
    );
    phaseStartedAt = Date.now();
  }

  phase('container: starting postgres:16-alpine (a first run pulls the image)');
  let container: StartedPostgreSqlContainer;
  try {
    container = await new PostgreSqlContainer('postgres:16-alpine')
      .withStartupTimeout(CONTAINER_STARTUP_MS)
      .withDatabase('partspeddle_test')
      .withUsername('test')
      .withPassword('test')
      .start();
  } catch (error) {
    throw new Error(
      `Could not start the postgres container: ${(error as Error).message}. ` +
        'If this is an image pull, `docker pull postgres:16-alpine` makes it visible.',
    );
  }
  done(` at ${container.getHost()}:${container.getMappedPort(5432)}`);

  const url = container.getConnectionUri();
  process.env.DATABASE_URL = url;
  process.env.JWT_SECRET = 'test-secret-that-is-at-least-32-chars-long';

  // `migrate deploy`, not `db push`: pushing would test a schema nobody deploys,
  // and would leave the committed migrations unexercised until production.
  phase(`migrations: prisma migrate deploy (${DB_PACKAGE})`);
  execSync('pnpm prisma migrate deploy', {
    cwd: DB_PACKAGE,
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'inherit',
  });
  done();

  phase('server: buildServer()');
  const { buildServer } = await import('../../src/server');
  const app = await buildServer();
  done();

  return { app, container };
}

export async function stopHarness(harness: Harness): Promise<void> {
  phase('teardown: closing the server and stopping the container');
  await harness.app.close();
  await harness.container.stop();
  done();
}

/** Order matters: children before `User`. */
export async function truncateAll(app: FastifyInstance): Promise<void> {
  await app.prisma.auditLog.deleteMany();
  await app.prisma.session.deleteMany();
  await app.prisma.verificationToken.deleteMany();
  await app.prisma.buyerProfile.deleteMany();
  await app.prisma.sellerProfile.deleteMany();
  await app.prisma.user.deleteMany();
}
