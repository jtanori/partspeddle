import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { signAccessToken } from '@partspeddle/auth';
import type { ZodFastifyInstance } from '../../src/types';
import type { InMemoryRepository } from '../../src/services/repository';

/**
 * Profile routes, driven through the real server (Issue #23).
 *
 * The routes used to reach `app.prisma` directly. Every other route in this
 * service takes its storage from the injected `AuthRepository`, which is what
 * lets the suite run without a database — but `/me` and `/buyer` were reachable
 * only through Prisma. `buildServer({ repository })` supplies a database
 * stand-in that exposes no model accessors at all, so these routes answered 500
 * and the seam could not see them.
 *
 * Issue #2 is still covered here: `preferredLang` is a `User` column, sending
 * the validated body straight to the buyer profile makes Prisma reject the PATCH
 * with "Unknown argument `preferredLang`". That assertion used to read a fake
 * Prisma client; it now reads the repository's own state, which is the same
 * destination seen from the seam we actually test through.
 */

const JWT_SECRET = 'test-secret-that-is-at-least-32-chars-long';
const PASSWORD_HASH = 'stored-hash-that-must-never-be-returned';
const MISSING_USER_ID = '00000000-0000-4000-8000-999999999999';

let app: ZodFastifyInstance;
let repo: InMemoryRepository;
let token: string;
let ghostToken: string;
let userId: string;

async function makeToken(sub: string, email: string): Promise<string> {
  const { token: jwt } = await signAccessToken(
    { sub, email, role: 'BUYER', country: 'US' },
    {
      secret: JWT_SECRET,
      issuer: 'partspeddle',
      accessTokenTtl: '15m',
      refreshTokenTtl: '7d',
    },
  );
  return jwt;
}

beforeEach(async () => {
  process.env.JWT_SECRET = JWT_SECRET;
  process.env.ALLOW_HEADER_AUTH = '0';

  // Imported after the environment is set: `middleware/auth` resolves the JWT
  // secret at module load, so importing it first would capture the dev default.
  const { buildServer } = await import('../../src/server');
  const { createInMemoryRepository } = await import('../../src/services/repository');

  repo = createInMemoryRepository();
  const user = await repo.createUser({
    email: 'buyer@example.com',
    passwordHash: PASSWORD_HASH,
    role: 'BUYER',
    country: 'US',
    preferredLang: 'EN',
    buyerProfile: { userId: '', firstName: 'Ana', lastName: 'Diaz' },
  });
  userId = user.id;

  token = await makeToken(userId, 'buyer@example.com');
  ghostToken = await makeToken(MISSING_USER_ID, 'ghost@example.com');

  app = await buildServer({ repository: repo, authOptions: { jwtSecret: JWT_SECRET } });
  await app.ready();
});

afterEach(async () => {
  await app.close();
});

describe('GET /api/v1/profile/me', () => {
  it('returns the profile without the password hash', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/profile/me',
      headers: { authorization: `Bearer ${token}` },
    });

    expect(res.statusCode).toBe(200);

    const body = res.json();
    expect(body).toMatchObject({
      id: userId,
      email: 'buyer@example.com',
      role: 'BUYER',
      preferredLang: 'EN',
      buyerProfile: { firstName: 'Ana', lastName: 'Diaz' },
    });
    expect(body).not.toHaveProperty('passwordHash');
    expect(JSON.stringify(body)).not.toContain(PASSWORD_HASH);
  });

  it('answers 404 when the token names a user that no longer exists', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/profile/me',
      headers: { authorization: `Bearer ${ghostToken}` },
    });

    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ error: 'User not found', code: 'NOT_FOUND' });
  });

  it('is still authenticated — no token, no profile', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/profile/me' });
    expect(res.statusCode).toBe(401);
  });
});

describe('GET /api/v1/profile/me — a seller', () => {
  it('returns the seller profile and no buyer profile', async () => {
    const seller = await repo.createUser({
      email: 'seller@example.com',
      passwordHash: PASSWORD_HASH,
      role: 'SELLER',
      country: 'MX',
      preferredLang: 'ES',
      sellerProfile: {
        userId: '',
        businessName: 'Yonkes del Norte',
        businessPhone: '+526641234567',
        yardAddressLine1: 'Calle Primera 100',
        yardCity: 'Tijuana',
        yardState: 'BC',
        yardPostalCode: '22000',
        yardCountry: 'MX',
        verificationStatus: 'VERIFIED',
      },
    });
    const sellerToken = await makeToken(seller.id, seller.email);

    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/profile/me',
      headers: { authorization: `Bearer ${sellerToken}` },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      role: 'SELLER',
      buyerProfile: null,
      sellerProfile: { businessName: 'Yonkes del Norte', verificationStatus: 'VERIFIED' },
    });
  });
});

describe('PATCH /api/v1/profile/buyer — a user with no buyer profile', () => {
  it('answers 404 and writes nothing at all', async () => {
    const seller = await repo.createUser({
      email: 'seller-no-profile@example.com',
      passwordHash: PASSWORD_HASH,
      role: 'SELLER',
      country: 'MX',
      preferredLang: 'EN',
      sellerProfile: {
        userId: '',
        businessName: 'Sin Perfil',
        businessPhone: '+526641234568',
        yardAddressLine1: 'Calle Segunda 200',
        yardCity: 'Tijuana',
        yardState: 'BC',
        yardPostalCode: '22000',
        yardCountry: 'MX',
        verificationStatus: 'PENDING',
      },
    });
    const sellerToken = await makeToken(seller.id, seller.email);

    const res = await app.inject({
      method: 'PATCH',
      url: '/api/v1/profile/buyer',
      headers: { authorization: `Bearer ${sellerToken}` },
      payload: { preferredLang: 'ES', firstName: 'Nadie' },
    });

    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ code: 'NOT_FOUND' });

    // The write must not happen before the failure: `preferredLang` is a User
    // column, and it used to be committed before the missing profile threw.
    expect(repo._raw.users.get('seller-no-profile@example.com')?.preferredLang).toBe('EN');
  });
});

describe('PATCH /api/v1/profile/buyer — the profile disappears mid-request', () => {
  it('answers 404 and leaves the user row untouched', async () => {
    // The pre-check passes, then the row is deleted before the write — the window
    // a pre-check alone cannot close. The wrapper performs the write it is asked
    // for and finds the row gone, so the real implementation runs rather than
    // being stubbed away: a write that committed the language first would show
    // up here as `ES` on a 404 response.
    const { buildServer } = await import('../../src/server');
    const racing = {
      ...repo,
      updateBuyerProfile: async (
        id: string,
        input: Parameters<typeof repo.updateBuyerProfile>[1],
      ) => {
        repo._raw.buyerProfiles.delete(id);
        return repo.updateBuyerProfile(id, input);
      },
    };
    const racingApp = await buildServer({
      repository: racing,
      authOptions: { jwtSecret: JWT_SECRET },
    });
    await racingApp.ready();

    const res = await racingApp.inject({
      method: 'PATCH',
      url: '/api/v1/profile/buyer',
      headers: { authorization: `Bearer ${token}` },
      payload: { preferredLang: 'ES' },
    });

    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ code: 'NOT_FOUND' });
    // The user row is still there; only the profile is gone. Nothing may commit.
    // `_raw.users` is keyed by email, not id.
    expect(repo._raw.users.get('buyer@example.com')?.preferredLang).toBe('EN');

    await racingApp.close();
  });
});

describe('PATCH /api/v1/profile/buyer — preferredLang routing (Issue #2)', () => {
  it('writes preferredLang to the user, never to the buyer profile', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/v1/profile/buyer',
      headers: { authorization: `Bearer ${token}` },
      payload: { preferredLang: 'ES', firstName: 'Juan' },
    });

    expect(res.statusCode).toBe(200);

    // The field lands on the user...
    expect(repo._raw.users.get('buyer@example.com')?.preferredLang).toBe('ES');

    // ...and must not appear on the buyer profile, which is what made Prisma
    // throw "Unknown argument `preferredLang`" and reject the whole PATCH.
    const profile = repo._raw.buyerProfiles.get(userId);
    expect(profile?.firstName).toBe('Juan');
    expect(profile).not.toHaveProperty('preferredLang');
  });

  it('does not touch the user when preferredLang is absent', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/v1/profile/buyer',
      headers: { authorization: `Bearer ${token}` },
      payload: { firstName: 'Juan' },
    });

    expect(res.statusCode).toBe(200);
    expect(repo._raw.users.get('buyer@example.com')?.preferredLang).toBe('EN');
  });

  it('is still authenticated — no token, no write', async () => {
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/v1/profile/buyer',
      payload: { preferredLang: 'ES' },
    });

    expect(res.statusCode).toBe(401);
    expect(repo._raw.users.get('buyer@example.com')?.preferredLang).toBe('EN');
  });
});
