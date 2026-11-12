import { describe, expect, it, beforeAll, afterAll, vi } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { signAccessToken } from '@partspeddle/auth';

/**
 * Issue #2, Feature List item 1:
 *
 *   Fix `auth-service/src/routes/profile.ts`: do not pass `preferredLang` to
 *   `BuyerProfile` (it belongs to `User`).
 *
 * `preferredLang` is a `User` column. Sending the validated body straight to
 * `buyerProfile.update` makes Prisma reject the whole PATCH with
 * "Unknown argument `preferredLang`", so a buyer cannot change their language.
 *
 * The route had no test at all: the fix was correct but nothing stopped it from
 * regressing. This asserts the destination of the field, not just the status
 * code — the previous shape returns 200 against a permissive fake either way.
 */

const JWT_SECRET = 'test-secret-that-is-at-least-32-chars-long';

interface UpdateCall {
  model: 'user' | 'buyerProfile';
  args: any;
}

const calls: UpdateCall[] = [];

function fakePrisma() {
  return {
    user: {
      async findUnique() {
        return { id: 'user-1', email: 'buyer@example.com', preferredLang: 'EN' };
      },
      async update(args: any) {
        calls.push({ model: 'user', args });
        return { id: 'user-1', preferredLang: args.data.preferredLang };
      },
    },
    buyerProfile: {
      async update(args: any) {
        calls.push({ model: 'buyerProfile', args });
        return { id: 'profile-1', ...args.data };
      },
    },
  };
}

let app: FastifyInstance;
let token: string;

beforeAll(async () => {
  process.env.JWT_SECRET = JWT_SECRET;
  process.env.ALLOW_HEADER_AUTH = '0';

  // Imported after the environment is set: `middleware/auth` resolves the JWT
  // secret at module load, so importing it first would capture the dev default.
  const { profileRoutes } = await import('../../src/routes/profile');

  app = Fastify({
    logger: false,
  }).withTypeProvider<ZodTypeProvider>() as unknown as FastifyInstance;
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorate('prisma', fakePrisma());
  app.decorate('logger', { info() {}, warn() {}, error() {}, debug() {} });

  await app.register(profileRoutes, { prefix: '/api/v1/profile' });

  token = (
    await signAccessToken(
      { sub: 'user-1', email: 'buyer@example.com', role: 'BUYER', country: 'US' },
      {
        secret: JWT_SECRET,
        issuer: 'partspeddle',
        accessTokenTtl: '15m',
        refreshTokenTtl: '7d',
      },
    )
  ).token;
});

afterAll(async () => {
  await app.close();
});

describe('PATCH /api/v1/profile/buyer — preferredLang routing (Issue #2)', () => {
  it('writes preferredLang to User, never to BuyerProfile', async () => {
    calls.length = 0;

    const res = await app.inject({
      method: 'PATCH',
      url: '/api/v1/profile/buyer',
      headers: { authorization: `Bearer ${token}` },
      payload: { preferredLang: 'ES', firstName: 'Juan' },
    });

    expect(res.statusCode).toBe(200);

    const userCalls = calls.filter((c) => c.model === 'user');
    const profileCalls = calls.filter((c) => c.model === 'buyerProfile');

    // The field goes to User...
    expect(userCalls).toHaveLength(1);
    expect(userCalls[0].args.where).toEqual({ id: 'user-1' });
    expect(userCalls[0].args.data).toEqual({ preferredLang: 'ES' });

    // ...and must not appear in the BuyerProfile payload, which is what made
    // Prisma throw "Unknown argument `preferredLang`".
    expect(profileCalls).toHaveLength(1);
    expect(profileCalls[0].args.data).not.toHaveProperty('preferredLang');
    expect(profileCalls[0].args.data).toMatchObject({ firstName: 'Juan' });
  });

  it('does not touch User when preferredLang is absent', async () => {
    calls.length = 0;

    const res = await app.inject({
      method: 'PATCH',
      url: '/api/v1/profile/buyer',
      headers: { authorization: `Bearer ${token}` },
      payload: { firstName: 'Juan' },
    });

    expect(res.statusCode).toBe(200);
    expect(calls.filter((c) => c.model === 'user')).toHaveLength(0);
  });

  it('is still authenticated — no token, no write', async () => {
    calls.length = 0;

    const res = await app.inject({
      method: 'PATCH',
      url: '/api/v1/profile/buyer',
      payload: { preferredLang: 'ES' },
    });

    expect(res.statusCode).toBe(401);
    expect(calls).toHaveLength(0);
  });
});

vi.setConfig({ testTimeout: 15000 });
