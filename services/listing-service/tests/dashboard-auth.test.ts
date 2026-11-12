import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Regression (tenant isolation).
 *
 * `dashboardRoutes` used to read `(request as any).user.id`. The JWT payload has
 * `sub`, not `id`, so that expression was always `undefined` — and Prisma treats
 * `where: { sellerId: undefined }` as *no filter*. A seller asking for "my
 * inventory" therefore received every listing on the platform.
 *
 * These tests fail if the routes go back to (a) reading a non-existent property,
 * or (b) querying without checking that an id was actually resolved.
 */

const findMany = vi.fn();
const count = vi.fn();

vi.mock('@partspeddle/db', () => ({
  prisma: { listing: { findMany, count } },
}));

const { buildListingApp } = await import('../src/index');

/**
 * Drives the app through its real guard using the documented dev path
 * (`ALLOW_HEADER_AUTH=1` + `x-user-id`), so these assertions cover the same
 * code that runs in production rather than a stubbed hook.
 */
function appWithUser(userId?: string) {
  process.env.ALLOW_HEADER_AUTH = '1';
  const app = buildListingApp();
  return { app, headers: userId ? { 'x-user-id': userId } : {} };
}

describe('seller dashboard tenant isolation', () => {
  beforeEach(() => {
    findMany.mockReset().mockResolvedValue([]);
    count.mockReset().mockResolvedValue(0);
  });

  afterEach(() => {
    delete process.env.ALLOW_HEADER_AUTH;
  });

  it('rejects an unauthenticated request instead of returning every listing', async () => {
    const { app, headers } = appWithUser();
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/listings/seller/inventory',
      headers,
    });

    expect(res.statusCode).toBe(401);
    expect(findMany).not.toHaveBeenCalled();
    await app.close();
  });

  it('scopes the inventory query to the caller', async () => {
    const { app, headers } = appWithUser('seller-1');
    const res = await app.inject({
      method: 'GET',
      url: '/api/v1/listings/seller/inventory',
      headers,
    });

    expect(res.statusCode).toBe(200);
    expect(findMany).toHaveBeenCalledTimes(1);
    const [args] = findMany.mock.calls[0];
    expect(args.where.sellerId).toBe('seller-1');
    // The original bug in one assertion: an undefined filter means "all rows".
    expect(args.where.sellerId).toBeDefined();
    await app.close();
  });

  it('scopes every stats query to the caller', async () => {
    const { app, headers } = appWithUser('seller-1');
    const res = await app.inject({ method: 'GET', url: '/api/v1/listings/seller/stats', headers });

    expect(res.statusCode).toBe(200);
    expect(count).toHaveBeenCalledTimes(3);
    for (const [args] of count.mock.calls) {
      expect(args.where.sellerId).toBe('seller-1');
    }
    await app.close();
  });

  it('never falls back to an unfiltered stats query', async () => {
    const { app, headers } = appWithUser();
    const res = await app.inject({ method: 'GET', url: '/api/v1/listings/seller/stats', headers });

    expect(res.statusCode).toBe(401);
    expect(count).not.toHaveBeenCalled();
    await app.close();
  });
});
