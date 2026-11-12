import type { FastifyInstance } from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Regression — the payment service mixes two credential types under one prefix.
 *
 * `checkoutRoutes` needs a user JWT. `payoutRoutes` holds `/border-scan/:orderId`,
 * which the parcel company's scanner calls with a shared `x-scanner-secret`
 * header and no user token.
 *
 * Mounting the whole prefix behind `createRequireAuth()` made every border scan
 * return 401 before `authenticateScanner()` ran, so escrow could never be
 * released. These tests pin the split:
 *
 *   - checkout    -> JWT only (401 UNAUTHORIZED without one)
 *   - border-scan -> scanner secret only (its own 401 SCANNER_UNAUTHORIZED)
 *   - quote       -> open, because it only calculates a split
 */

const findUnique = vi.fn();

vi.mock('@partspeddle/db', () => ({
  prisma: {
    order: { findUnique, update: vi.fn() },
    listing: { findUnique: vi.fn() },
  },
}));

const { buildPaymentApp } = await import('../src/index');

const SECRET = 'scanner-secret-for-test';
const ORDER_ID = '11111111-1111-1111-1111-111111111111';

let app: FastifyInstance;

describe('payment prefix credential split', () => {
  beforeEach(() => {
    process.env.BORDER_SCANNER_SECRET = SECRET;
    findUnique.mockReset().mockResolvedValue(null);
    // A fresh app per test so route hooks cannot leak between cases.
    app = buildPaymentApp();
  });

  afterEach(async () => {
    delete process.env.BORDER_SCANNER_SECRET;
    await app.close();
  });

  it('lets a border scan reach its own auth instead of the JWT guard', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/payments/border-scan/${ORDER_ID}`,
      headers: { 'x-scanner-secret': SECRET },
    });

    // Auth passed, so the handler ran and looked the order up; the stub
    // returns null, hence 404. A 401 UNAUTHORIZED here means the JWT guard
    // is swallowing scanner traffic again.
    expect(res.statusCode).not.toBe(401);
    expect(res.json()).not.toMatchObject({ code: 'UNAUTHORIZED' });
    expect(findUnique).toHaveBeenCalledOnce();
  });

  it('still rejects a border scan with the wrong scanner secret', async () => {
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/payments/border-scan/${ORDER_ID}`,
      headers: { 'x-scanner-secret': 'wrong' },
    });

    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ code: 'SCANNER_UNAUTHORIZED' });
    expect(findUnique).not.toHaveBeenCalled();
  });

  it('fails closed when no scanner secret is configured', async () => {
    delete process.env.BORDER_SCANNER_SECRET;
    const res = await app.inject({
      method: 'POST',
      url: `/api/v1/payments/border-scan/${ORDER_ID}`,
      headers: { 'x-scanner-secret': 'anything' },
    });

    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ code: 'SCANNER_AUTH_UNCONFIGURED' });
  });

  it('serves the split quote without any credential', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/v1/payments/quote?amount=250' });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ feeCents: 3000, payoutCents: 22000 });
  });

  it('keeps checkout behind the JWT guard', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/payments/create-intent',
      payload: { listingId: ORDER_ID },
    });

    expect(res.statusCode).toBe(401);
    expect(res.json()).toMatchObject({ code: 'UNAUTHORIZED' });
  });
});
