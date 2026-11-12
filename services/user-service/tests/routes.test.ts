import { describe, expect, it, beforeAll, afterAll, beforeEach } from 'vitest';
import Fastify, { type FastifyInstance } from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { signAccessToken } from '@partspeddle/auth';
import { addressRoutes } from '../src/routes/addresses';
import { savedVehicleRoutes } from '../src/routes/saved-vehicles';

const JWT_SECRET = 'test-secret-that-is-at-least-32-chars-long';

/**
 * Every `create` payload handed to Prisma, in order.
 *
 * Issue #2: `Address.userId` and `SavedVehicle.userId` are NOT NULL and are not
 * part of the request body, so the routes must supply them from the token.
 * Asserting on the response alone does not prove that — the fake echoes `data`
 * back, so it still returns 201 and a plausible body when `userId` is dropped.
 * Capturing the payload is what makes the contract observable.
 */
const createArgs: { address: Record<string, unknown>[]; savedVehicle: Record<string, unknown>[] } =
  { address: [], savedVehicle: [] };

/** Minimal in-memory stand-in for the Prisma models the routes touch. */
function fakePrisma() {
  const addresses: any[] = [];
  const vehicles: any[] = [];
  const profiles = new Map<string, { id: string }>();
  profiles.set('user-1', { id: 'profile-1' });

  return {
    buyerProfile: {
      async findUnique({ where }: any) {
        return profiles.get(where.userId) ?? null;
      },
    },
    address: {
      async create({ data }: any) {
        createArgs.address.push(data);
        const row = { id: `addr-${addresses.length + 1}`, ...data };
        addresses.push(row);
        return row;
      },
    },
    savedVehicle: {
      async create({ data }: any) {
        createArgs.savedVehicle.push(data);
        const row = { id: `veh-${vehicles.length + 1}`, ...data };
        vehicles.push(row);
        return row;
      },
    },
  };
}

let app: FastifyInstance;
let token: string;

beforeAll(async () => {
  process.env.JWT_SECRET = JWT_SECRET;
  process.env.ALLOW_HEADER_AUTH = '0';

  app = Fastify({
    logger: false,
  }).withTypeProvider<ZodTypeProvider>() as unknown as FastifyInstance;
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorate('prisma', fakePrisma());
  app.decorate('logger', { info() {}, warn() {}, error() {}, debug() {} });

  await app.register(addressRoutes, { prefix: '/api/v1/addresses' });
  await app.register(savedVehicleRoutes, { prefix: '/api/v1/saved-vehicles' });

  token = (
    await signAccessToken(
      { sub: 'user-1', email: 'buyer@example.com', role: 'BUYER', country: 'US' },
      { secret: JWT_SECRET, issuer: 'partspeddle', accessTokenTtl: '15m', refreshTokenTtl: '7d' },
    )
  ).token;
});

afterAll(async () => {
  await app.close();
});

beforeEach(() => {
  // Without this, `.at(-1)` can read the previous test's payload, so a request
  // that creates nothing still satisfies the assertion.
  createArgs.address.length = 0;
  createArgs.savedVehicle.length = 0;
});

describe('user-service auth', () => {
  it('rejects requests without a bearer token', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/v1/addresses', payload: {} });
    expect(res.statusCode).toBe(401);
    expect(res.json().code).toBe('UNAUTHORIZED');
  });

  it('rejects a forged bearer token', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/addresses',
      headers: { authorization: 'Bearer not-a-real-jwt' },
      payload: {},
    });
    expect(res.statusCode).toBe(401);
  });

  it('ignores the spoofable x-user-id header when header auth is disabled', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/addresses',
      headers: { 'x-user-id': 'attacker' },
      payload: {},
    });
    expect(res.statusCode).toBe(401);
  });
});

describe('POST /api/v1/addresses', () => {
  const validAddress = {
    label: 'Home',
    recipientName: 'Juan García',
    line1: '123 Main Street',
    city: 'San Diego',
    state: 'CA',
    postalCode: '92101',
    country: 'US',
  };

  it('creates an address for the authenticated buyer', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/addresses',
      headers: { authorization: `Bearer ${token}` },
      payload: validAddress,
    });

    expect(res.statusCode).toBe(201);
    expect(res.json().buyerProfileId).toBe('profile-1');
    expect(res.json().label).toBe('Home');
  });

  it('rejects an invalid payload with a validation error', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/addresses',
      headers: { authorization: `Bearer ${token}` },
      payload: { ...validAddress, country: 'FR' },
    });

    expect(res.statusCode).toBe(400);
  });

  it('persists userId from the token on create (Issue #2)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/addresses',
      headers: { authorization: `Bearer ${token}` },
      payload: validAddress,
    });

    // Status + call count first: without them the payload assertion can read a
    // stale entry and pass even when this request wrote nothing.
    expect(res.statusCode).toBe(201);
    expect(createArgs.address).toHaveLength(1);

    const data = createArgs.address[0];
    expect(data.userId).toBe('user-1');
    expect(data.buyerProfileId).toBe('profile-1');
  });

  it('discards a client-supplied userId and uses the token subject', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/addresses',
      headers: { authorization: `Bearer ${token}` },
      payload: { ...validAddress, userId: 'attacker-user' },
    });

    expect(res.statusCode).toBe(201);
    expect(createArgs.address).toHaveLength(1);

    // `AddressSchema` strips unknown keys, so `userId` never reaches the
    // handler; the route then sets it from the verified token. Either layer
    // alone would satisfy the caller, so assert the persisted value.
    const data = createArgs.address[0];
    expect(data.userId).toBe('user-1');
    expect(data.userId).not.toBe('attacker-user');
  });
});

describe('POST /api/v1/saved-vehicles', () => {
  it('creates a saved vehicle for the authenticated buyer', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/saved-vehicles',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        label: 'My truck',
        make: 'Toyota',
        model: 'Tacoma',
        year: 2019,
      },
    });

    expect(res.statusCode).toBe(201);
    expect(res.json().make).toBe('Toyota');
    expect(res.json().buyerProfileId).toBe('profile-1');
  });

  it('rejects a VIN with forbidden characters', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/saved-vehicles',
      headers: { authorization: `Bearer ${token}` },
      payload: {
        label: 'Bad VIN',
        make: 'Toyota',
        model: 'Tacoma',
        year: 2019,
        vin: '1HGCM82633A00435I',
      },
    });

    expect(res.statusCode).toBe(400);
  });

  it('persists userId from the token on create (Issue #2)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/saved-vehicles',
      headers: { authorization: `Bearer ${token}` },
      payload: { label: 'My truck', make: 'Toyota', model: 'Tacoma', year: 2019 },
    });

    expect(res.statusCode).toBe(201);
    expect(createArgs.savedVehicle).toHaveLength(1);

    const data = createArgs.savedVehicle[0];
    expect(data.userId).toBe('user-1');
    expect(data.buyerProfileId).toBe('profile-1');
  });
});
