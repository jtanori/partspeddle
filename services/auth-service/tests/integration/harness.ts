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
 */
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance } from 'fastify';

export const RUN_INTEGRATION = process.env.RUN_INTEGRATION === '1';

/** Absolute path to `packages/db`, resolved from this file rather than `process.cwd()`. */
const DB_PACKAGE = fileURLToPath(new URL('../../../../packages/db', import.meta.url));

export interface Harness {
  app: FastifyInstance;
  container: StartedPostgreSqlContainer;
}

export async function startHarness(): Promise<Harness> {
  const container = await new PostgreSqlContainer('postgres:16-alpine')
    .withDatabase('partspeddle_test')
    .withUsername('test')
    .withPassword('test')
    .start();

  const url = container.getConnectionUri();
  process.env.DATABASE_URL = url;
  process.env.JWT_SECRET = 'test-secret-that-is-at-least-32-chars-long';

  // `migrate deploy`, not `db push`: pushing would test a schema nobody deploys,
  // and would leave the committed migrations unexercised until production.
  execSync('pnpm prisma migrate deploy', {
    cwd: DB_PACKAGE,
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'inherit',
  });

  const { buildServer } = await import('../../src/server');
  const app = await buildServer();
  return { app, container };
}

export async function stopHarness(harness: Harness): Promise<void> {
  await harness.app.close();
  await harness.container.stop();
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
