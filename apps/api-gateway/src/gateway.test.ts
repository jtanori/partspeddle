import { describe, expect, it } from 'vitest';
import { buildGateway, upstreams } from './index';

describe('api gateway route table', () => {
  it('exposes every documented service and engine prefix', () => {
    const prefixes = upstreams.map((u) => u.prefix);

    // TypeScript services (services/*)
    for (const prefix of [
      '/api/v1/auth',
      '/api/v1/users',
      '/api/v1/listings',
      '/api/v1/orders',
      '/api/v1/payments',
      '/api/v1/chat',
      '/api/v1/disputes',
    ]) {
      expect(prefixes).toContain(prefix);
    }

    // Rust engines (engines/*)
    for (const prefix of [
      '/api/v1/search',
      '/api/v1/fitment',
      '/api/v1/vin',
      '/api/v1/shipping',
      '/api/v1/pricing',
      '/api/v1/images',
      '/api/v1/trust',
    ]) {
      expect(prefixes).toContain(prefix);
    }
  });

  it('does not register overlapping prefixes', () => {
    const sorted = [...upstreams].sort((a, b) => a.prefix.length - b.prefix.length);
    for (let i = 0; i < sorted.length; i++) {
      for (let j = i + 1; j < sorted.length; j++) {
        expect(sorted[j].prefix.startsWith(sorted[i].prefix)).toBe(false);
      }
    }
  });

  it('defaults each upstream to its documented localhost port', () => {
    const expected: Record<string, number> = {
      '/api/v1/auth': 4001,
      '/api/v1/users': 4002,
      '/api/v1/listings': 4003,
      '/api/v1/orders': 4004,
      '/api/v1/payments': 4005,
      '/api/v1/chat': 4006,
      '/api/v1/disputes': 4007,
    };

    for (const [prefix, port] of Object.entries(expected)) {
      const upstream = upstreams.find((u) => u.prefix === prefix)!;
      // env() falls back to localhost when the variable is unset.
      expect(upstream.url).toContain(
        process.env[`${upstream.name.toUpperCase().replace(/-/g, '_')}_URL`] ?? `localhost:${port}`,
      );
    }
  });

  it('serves a health endpoint listing its upstreams', async () => {
    const app = await buildGateway();
    try {
      const res = await app.inject({ method: 'GET', url: '/health' });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.status).toBe('ok');
      expect(body.service).toBe('api-gateway');
      expect(body.upstreams).toHaveLength(upstreams.length);
    } finally {
      await app.close();
    }
  });
});
