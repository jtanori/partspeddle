/**
 * Integration tests against a real PostgreSQL instance via Testcontainers.
 *
 * Docker is unavailable in some environments (and in the agent sandbox), so the
 * suite is skipped unless RUN_INTEGRATION=1. The security rules themselves are
 * covered DB-free in tests/unit/auth-security.test.ts.
 */
const RUN_INTEGRATION = process.env.RUN_INTEGRATION === '1';

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { PostgreSqlContainer, StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { execSync } from 'node:child_process';
import type { FastifyInstance } from 'fastify';
import { HOOK_TIMEOUT_MS } from './harness';

let container: StartedPostgreSqlContainer;
let app: FastifyInstance;

beforeAll(async () => {
  if (!RUN_INTEGRATION) return;
  container = await new PostgreSqlContainer('postgres:16-alpine')
    .withDatabase('partspeddle_test')
    .withUsername('test')
    .withPassword('test')
    .start();

  process.env.DATABASE_URL = container.getConnectionUri();
  process.env.JWT_SECRET = 'test-secret-that-is-at-least-32-chars-long';

  // Run migrations
  execSync('cd ../../packages/db && pnpm prisma migrate deploy', {
    env: { ...process.env, DATABASE_URL: container.getConnectionUri() },
  });

  const { buildServer } = await import('../../src/server');
  app = await buildServer();
  // This file used to allow 60s, which a cold `postgres:16-alpine` pull exceeds —
  // measured at 144s on the machine that first ran it. The suite then failed as a
  // *hook* timeout, which reads like a broken test rather than a stopwatch, and
  // the shared harness's own budget is imported here so the two cannot drift.
}, HOOK_TIMEOUT_MS);

afterAll(async () => {
  if (!RUN_INTEGRATION) return;
  // A timed-out hook leaves `app` and `container` undefined. Closing them anyway
  // turned one failure into two and buried the first under a TypeError.
  if (container) await container.stop();
  if (app) await app.close();
});

beforeEach(async () => {
  if (!RUN_INTEGRATION) return;
  await app.prisma.auditLog.deleteMany();
  await app.prisma.session.deleteMany();
  await app.prisma.verificationToken.deleteMany();
  await app.prisma.buyerProfile.deleteMany();
  await app.prisma.sellerProfile.deleteMany();
  await app.prisma.user.deleteMany();
});

describe.skipIf(!RUN_INTEGRATION)('POST /api/v1/auth/register/buyer', () => {
  it('registers a new buyer', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register/buyer',
      payload: {
        email: 'buyer@example.com',
        password: 'SecurePass123!',
        firstName: 'Juan',
        lastName: 'García',
        country: 'US',
        preferredLang: 'ES',
        acceptTerms: true,
      },
    });

    expect(response.statusCode).toBe(201);
    const body = response.json();
    expect(body.userId).toBeDefined();

    const user = await app.prisma.user.findUnique({
      where: { email: 'buyer@example.com' },
      include: { buyerProfile: true },
    });

    expect(user).toBeTruthy();
    expect(user?.emailVerified).toBe(false);
    expect(user?.buyerProfile?.firstName).toBe('Juan');
  });

  it('rejects duplicate email', async () => {
    const payload = {
      email: 'dup@example.com',
      password: 'SecurePass123!',
      firstName: 'A',
      lastName: 'B',
      country: 'US',
      preferredLang: 'EN',
      acceptTerms: true,
    };

    await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register/buyer',
      payload,
    });

    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register/buyer',
      payload,
    });

    expect(response.statusCode).toBe(409);
    expect(response.json().code).toBe('EMAIL_TAKEN');
  });

  it('rejects weak password', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register/buyer',
      payload: {
        email: 'weak@example.com',
        password: 'weak',
        firstName: 'A',
        lastName: 'B',
        country: 'US',
        acceptTerms: true,
      },
    });

    expect(response.statusCode).toBe(400);
  });
});

describe.skipIf(!RUN_INTEGRATION)('POST /api/v1/auth/login', () => {
  beforeEach(async () => {
    await app.inject({
      method: 'POST',
      url: '/api/v1/auth/register/buyer',
      payload: {
        email: 'login@example.com',
        password: 'LoginPass123!',
        firstName: 'A',
        lastName: 'B',
        country: 'US',
        acceptTerms: true,
      },
    });
  });

  it('issues tokens on successful login', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        email: 'login@example.com',
        password: 'LoginPass123!',
      },
    });

    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.accessToken).toBeDefined();
    expect(body.refreshToken).toBeDefined();
  });

  it('rejects wrong password', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: {
        email: 'login@example.com',
        password: 'WrongPass123!',
      },
    });

    expect(response.statusCode).toBe(401);
  });
});
