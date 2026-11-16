import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { describe, expect, it, vi } from 'vitest';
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
      // Mounted by the services but missing from the table until #19.
      '/api/v1/profile',
      '/api/v1/addresses',
      '/api/v1/saved-vehicles',
      '/api/v1/sellers',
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
      '/api/v1/profile': 4001,
      '/api/v1/addresses': 4002,
      '/api/v1/saved-vehicles': 4002,
      '/api/v1/sellers': 4002,
    };

    for (const [prefix, port] of Object.entries(expected)) {
      const upstream = upstreams.find((u) => u.prefix === prefix);
      expect(upstream, `${prefix} is not in the upstream table`).toBeDefined();
      // Compare the port the proxy will actually dial. Building the expected
      // string from the same env var that configured the upstream made this
      // assertion vacuous: AUTH_SERVICE_URL=http://localhost:4002 still passed.
      expect(new URL(upstream!.url).port, `${prefix} dials the wrong port`).toBe(String(port));
    }
  });

  it('404s an unmounted prefix instead of proxying it (#19: no catch-all)', async () => {
    const app = await buildGateway();
    try {
      const res = await app.inject({ method: 'GET', url: '/api/v1/not-a-mount' });
      expect(res.statusCode).toBe(404);
    } finally {
      await app.close();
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

      // The count alone passes even when an entry is filed under the wrong name.
      const listed = (body.upstreams as Array<{ prefix: string }>).map((u) => u.prefix);
      for (const prefix of [
        '/api/v1/profile',
        '/api/v1/addresses',
        '/api/v1/saved-vehicles',
        '/api/v1/sellers',
      ]) {
        expect(listed).toContain(prefix);
      }
    } finally {
      await app.close();
    }
  });

  it('forwards the full /api/v1 path upstream for every service prefix', async () => {
    // Regression: `rewritePrefix: ''` REPLACES the matched prefix with an
    // empty string, so GET /api/v1/auth/login was forwarded as GET /login and
    // 404'd — every service mounts its full path.
    //
    // Assert on the path the upstream actually receives. Pointing the upstream
    // at a local listener and recording the request is the only way to catch
    // this; asserting on config values would not.
    const received: string[] = [];

    const server = createServer((req, res) => {
      received.push(req.url ?? '');
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;

    // `upstreams` is built at module load, so the env var must be set before
    // importing the gateway. Dynamic import after assignment is the reliable
    // way; a top-level import would have already captured localhost:4001.
    process.env.AUTH_SERVICE_URL = `http://127.0.0.1:${port}`;
    process.env.USER_SERVICE_URL = `http://127.0.0.1:${port}`;
    vi.resetModules();
    const { buildGateway: buildFresh } = await import('./index');
    const app = await buildFresh();
    try {
      // One prefix per upstream owner: auth-service and user-service. A prefix
      // added to the table but bound to the wrong upstream still 200s here only
      // if the path survives the hop, which is what `received` asserts.
      for (const path of [
        '/api/v1/auth/login',
        '/api/v1/profile/me',
        '/api/v1/addresses',
        '/api/v1/sellers',
        '/api/v1/saved-vehicles',
      ]) {
        const res = await app.inject({ method: 'GET', url: path });
        expect(res.statusCode, `${path} was not proxied`).toBe(200);
        expect(received, `${path} was rewritten before reaching the upstream`).toContain(path);
      }
    } finally {
      await app.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      delete process.env.AUTH_SERVICE_URL;
      delete process.env.USER_SERVICE_URL;
    }
  });
});
