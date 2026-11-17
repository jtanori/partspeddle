/**
 * `PATCH /api/v1/profile/buyer` against a real database.
 *
 * The unit suite drives this route through `createInMemoryRepository`, which is
 * the right tool for the password and token rules and the wrong one here: a stub
 * accepts `preferredLang` on the profile object, accepts any `$transaction`
 * callback, and invents whatever error code the test asks for. This file exists
 * for the four claims only a real client and a real schema can settle:
 *
 *   1. `$transaction` accepts the callback shape `PrismaAuthRepository` hands it
 *      (the client is cast to a structural type there, so TypeScript cannot check it).
 *   2. A missing row arrives as `P2025`, not as some other code.
 *   3. `preferredLang` is a `User` column and the names are `BuyerProfile` columns.
 *   4. Both writes are one transaction — observable only when the second fails.
 *
 * Run with `RUN_INTEGRATION=1 pnpm --filter @partspeddle/auth-service test`.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import {
  RUN_INTEGRATION,
  HOOK_TIMEOUT_MS,
  startHarness,
  stopHarness,
  truncateAll,
  type Harness,
} from './harness';
import type { FastifyInstance } from 'fastify';

const PASSWORD = 'SecurePass123!';

const buyerBody = (email: string) => ({
  email,
  password: PASSWORD,
  firstName: 'Juan',
  lastName: 'García',
  country: 'US' as const,
  acceptTerms: true as const,
});

const sellerBody = (email: string) => ({
  email,
  password: PASSWORD,
  businessName: 'Yonke El Norte',
  businessPhone: '6641234567',
  yardAddressLine1: 'Av. Reforma 100',
  yardCity: 'Tijuana',
  yardState: 'Baja California',
  yardPostalCode: '22000',
  yardCountry: 'MX' as const,
  acceptTerms: true as const,
  acceptSellerAgreement: true as const,
});

async function registerBuyer(app: FastifyInstance, email: string): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register/buyer',
    payload: buyerBody(email),
  });
  expect(res.statusCode).toBe(201);
  return res.json().userId as string;
}

async function registerSeller(app: FastifyInstance, email: string): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/register/seller',
    payload: sellerBody(email),
  });
  expect(res.statusCode).toBe(201);
  return res.json().userId as string;
}

async function login(app: FastifyInstance, email: string): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/api/v1/auth/login',
    payload: { email, password: PASSWORD },
  });
  expect(res.statusCode).toBe(200);
  return res.json().accessToken as string;
}

describe.skipIf(!RUN_INTEGRATION)('PATCH /api/v1/profile/buyer', () => {
  let harness: Harness;
  let app: FastifyInstance;

  beforeAll(async () => {
    harness = await startHarness();
    app = harness.app;
  }, HOOK_TIMEOUT_MS);

  afterAll(async () => {
    if (harness) await stopHarness(harness);
  });

  beforeEach(async () => {
    await truncateAll(app);
  });

  it('writes the language to User and the names to BuyerProfile', async () => {
    const userId = await registerBuyer(app, 'buyer@example.com');
    const token = await login(app, 'buyer@example.com');

    const res = await app.inject({
      method: 'PATCH',
      url: '/api/v1/profile/buyer',
      headers: { authorization: `Bearer ${token}` },
      payload: { firstName: 'Ana', lastName: 'Ruiz', preferredLang: 'ES' },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ firstName: 'Ana', lastName: 'Ruiz' });

    // Read back through the ORM, not through the route that just answered.
    const user = await app.prisma.user.findUnique({ where: { id: userId } });
    expect(user?.preferredLang).toBe('ES');

    const profile = await app.prisma.buyerProfile.findUnique({ where: { userId } });
    expect(profile).toMatchObject({ firstName: 'Ana', lastName: 'Ruiz' });
  });

  it('serves the same values from GET /me', async () => {
    await registerBuyer(app, 'me@example.com');
    const token = await login(app, 'me@example.com');

    await app.inject({
      method: 'PATCH',
      url: '/api/v1/profile/buyer',
      headers: { authorization: `Bearer ${token}` },
      payload: { firstName: 'Ana', preferredLang: 'ES' },
    });

    const me = await app.inject({
      method: 'GET',
      url: '/api/v1/profile/me',
      headers: { authorization: `Bearer ${token}` },
    });

    expect(me.statusCode).toBe(200);
    const body = me.json();
    expect(body.preferredLang).toBe('ES');
    expect(body.buyerProfile).toMatchObject({ firstName: 'Ana' });
    expect(body.passwordHash).toBeUndefined();
  });

  it('answers 404 for a seller and creates no buyer profile', async () => {
    const sellerId = await registerSeller(app, 'seller@example.com');
    const token = await login(app, 'seller@example.com');

    const res = await app.inject({
      method: 'PATCH',
      url: '/api/v1/profile/buyer',
      headers: { authorization: `Bearer ${token}` },
      payload: { firstName: 'Ana' },
    });

    expect(res.statusCode).toBe(404);
    expect(res.json().code).toBe('NOT_FOUND');
    expect(await app.prisma.buyerProfile.findUnique({ where: { userId: sellerId } })).toBeNull();
  });

  it('answers 404 when the profile row is already gone', async () => {
    const userId = await registerBuyer(app, 'gone@example.com');
    const token = await login(app, 'gone@example.com');
    await app.prisma.buyerProfile.delete({ where: { userId } });

    const res = await app.inject({
      method: 'PATCH',
      url: '/api/v1/profile/buyer',
      headers: { authorization: `Bearer ${token}` },
      payload: { preferredLang: 'ES', firstName: 'Ana' },
    });

    expect(res.statusCode).toBe(404);
    expect(res.json().code).toBe('NOT_FOUND');
  });

  /**
   * The repository, not the route: the service resolves the profile before it
   * writes, so this path is only reachable when the row disappears between the
   * check and the write. Calling the repository directly reproduces that ordering
   * deterministically instead of racing it.
   *
   * This is the M1 discriminator. Replace the `$transaction` callback in
   * `prisma-repository.ts` with two sequential awaits and the language is written
   * before the profile update throws — the returned value is still `null`, and
   * only the `preferredLang` assertion below turns red.
   */
  it('keeps the language when the profile disappears mid-write', async () => {
    const userId = await registerBuyer(app, 'race@example.com');
    expect((await app.prisma.user.findUnique({ where: { id: userId } }))?.preferredLang).toBe('EN');

    await app.prisma.buyerProfile.delete({ where: { userId } });

    const { PrismaAuthRepository } = await import('../../src/services/prisma-repository');
    const repo = new PrismaAuthRepository(app.prisma);

    const result = await repo.updateBuyerProfile(userId, {
      preferredLang: 'ES',
      profile: { firstName: 'Ana' },
    });

    expect(result).toBeNull();

    const after = await app.prisma.user.findUnique({ where: { id: userId } });
    expect(after?.preferredLang).toBe('EN');
  });
});
