import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Regression (tenant isolation) — see the sibling listing-service test.
 *
 * Order history read `(request as any).user.id`, which is always `undefined`
 * for a JWT payload (`sub`, not `id`). Prisma treats an undefined `where` field
 * as "no filter", so `/buyer/orders` returned *every* buyer's orders.
 */

const findMany = vi.fn();

vi.mock('@partspeddle/db', () => ({
  prisma: { order: { findMany } },
}));

const { buildOrderApp } = await import('../src/index');

function appFor(userId?: string) {
  process.env.ALLOW_HEADER_AUTH = '1';
  return {
    app: buildOrderApp(),
    headers: userId ? { 'x-user-id': userId } : {},
  };
}

describe('order history tenant isolation', () => {
  beforeEach(() => {
    findMany.mockReset().mockResolvedValue([]);
  });

  afterEach(() => {
    delete process.env.ALLOW_HEADER_AUTH;
  });

  it('rejects an unauthenticated buyer listing request', async () => {
    const { app, headers } = appFor();
    const res = await app.inject({ method: 'GET', url: '/api/v1/orders/buyer/orders', headers });

    expect(res.statusCode).toBe(401);
    expect(findMany).not.toHaveBeenCalled();
    await app.close();
  });

  it('rejects an unauthenticated seller listing request', async () => {
    const { app, headers } = appFor();
    const res = await app.inject({ method: 'GET', url: '/api/v1/orders/seller/orders', headers });

    expect(res.statusCode).toBe(401);
    expect(findMany).not.toHaveBeenCalled();
    await app.close();
  });

  it('filters buyer orders by the caller', async () => {
    const { app, headers } = appFor('buyer-1');
    const res = await app.inject({ method: 'GET', url: '/api/v1/orders/buyer/orders', headers });

    expect(res.statusCode).toBe(200);
    const [args] = findMany.mock.calls[0];
    expect(args.where.buyerId).toBe('buyer-1');
    expect(args.where.buyerId).toBeDefined();
    await app.close();
  });

  it('filters seller orders by the caller', async () => {
    const { app, headers } = appFor('seller-1');
    const res = await app.inject({ method: 'GET', url: '/api/v1/orders/seller/orders', headers });

    expect(res.statusCode).toBe(200);
    const [args] = findMany.mock.calls[0];
    expect(args.where.sellerId).toBe('seller-1');
    expect(args.where.sellerId).toBeDefined();
    await app.close();
  });
});
