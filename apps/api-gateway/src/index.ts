import Fastify from 'fastify';
import proxy from '@fastify/http-proxy';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';

/**
 * API Gateway — public entrypoint on :4000.
 *
 * Routes are split between Rust engines and TypeScript services. Each entry is
 * proxied with the prefix stripped, so `/api/v1/auth/login` reaches
 * `http://localhost:4001/api/v1/auth/login`.
 */

interface Upstream {
  prefix: string;
  url: string;
  kind: 'engine' | 'service';
  name: string;
}

export const upstreams: Upstream[] = [
  // ─── Rust engines ───────────────────────────────
  {
    prefix: '/api/v1/search',
    url: env('SEARCH_INDEXER_URL', 'http://localhost:5007'),
    kind: 'engine',
    name: 'search-indexer',
  },
  {
    prefix: '/api/v1/fitment',
    url: env('FITMENT_ENGINE_URL', 'http://localhost:5001'),
    kind: 'engine',
    name: 'fitment-engine',
  },
  {
    prefix: '/api/v1/vin',
    url: env('VIN_ENGINE_URL', 'http://localhost:5002'),
    kind: 'engine',
    name: 'vin-engine',
  },
  {
    prefix: '/api/v1/shipping',
    url: env('SHIPPING_ENGINE_URL', 'http://localhost:5004'),
    kind: 'engine',
    name: 'shipping-engine',
  },
  {
    prefix: '/api/v1/pricing',
    url: env('PRICING_ENGINE_URL', 'http://localhost:5005'),
    kind: 'engine',
    name: 'pricing-engine',
  },
  {
    prefix: '/api/v1/images',
    url: env('IMAGE_PIPELINE_URL', 'http://localhost:5006'),
    kind: 'engine',
    name: 'image-pipeline',
  },
  {
    prefix: '/api/v1/trust',
    url: env('TRUST_ENGINE_URL', 'http://localhost:5008'),
    kind: 'engine',
    name: 'trust-engine',
  },

  // ─── TypeScript services ────────────────────────
  {
    prefix: '/api/v1/auth',
    url: env('AUTH_SERVICE_URL', 'http://localhost:4001'),
    kind: 'service',
    name: 'auth-service',
  },
  {
    prefix: '/api/v1/users',
    url: env('USER_SERVICE_URL', 'http://localhost:4002'),
    kind: 'service',
    name: 'user-service',
  },
  // Mounted by auth-service and user-service but absent from this table until
  // #19, so they 404'd through the gateway and worked only on the service ports.
  {
    prefix: '/api/v1/profile',
    url: env('AUTH_SERVICE_URL', 'http://localhost:4001'),
    kind: 'service',
    name: 'auth-service',
  },
  {
    prefix: '/api/v1/addresses',
    url: env('USER_SERVICE_URL', 'http://localhost:4002'),
    kind: 'service',
    name: 'user-service',
  },
  {
    prefix: '/api/v1/saved-vehicles',
    url: env('USER_SERVICE_URL', 'http://localhost:4002'),
    kind: 'service',
    name: 'user-service',
  },
  {
    prefix: '/api/v1/sellers',
    url: env('USER_SERVICE_URL', 'http://localhost:4002'),
    kind: 'service',
    name: 'user-service',
  },
  {
    prefix: '/api/v1/listings',
    url: env('LISTING_SERVICE_URL', 'http://localhost:4003'),
    kind: 'service',
    name: 'listing-service',
  },
  {
    prefix: '/api/v1/orders',
    url: env('ORDER_SERVICE_URL', 'http://localhost:4004'),
    kind: 'service',
    name: 'order-service',
  },
  {
    prefix: '/api/v1/payments',
    url: env('PAYMENT_SERVICE_URL', 'http://localhost:4005'),
    kind: 'service',
    name: 'payment-service',
  },
  {
    prefix: '/api/v1/chat',
    url: env('CHAT_SERVICE_URL', 'http://localhost:4006'),
    kind: 'service',
    name: 'chat-service',
  },
  {
    prefix: '/api/v1/disputes',
    url: env('DISPUTE_SERVICE_URL', 'http://localhost:4007'),
    kind: 'service',
    name: 'dispute-service',
  },
];

function env(key: string, fallback: string): string {
  return process.env[key] ?? fallback;
}

export async function buildGateway() {
  const app = Fastify({ logger: false, trustProxy: true });

  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(cors, {
    origin: process.env.NODE_ENV === 'production' ? ['https://partspeddle.com'] : true,
    credentials: true,
  });
  await app.register(rateLimit, { max: 300, timeWindow: '1 minute' });

  app.get('/health', async () => ({
    status: 'ok',
    service: 'api-gateway',
    version: '0.1.0',
    upstreams: upstreams.map((u) => ({ prefix: u.prefix, name: u.name, kind: u.kind })),
  }));

  for (const upstream of upstreams) {
    await app.register(proxy, {
      upstream: upstream.url,
      prefix: upstream.prefix,
      // `rewritePrefix` REPLACES the matched prefix, it does not preserve it.
      // An empty string therefore stripped `/api/v1/auth` -> `/login`, and
      // every proxied route 404'd because each service mounts its full path
      // (`/api/v1/auth`, `/api/v1/addresses`, …). Setting it to the prefix
      // itself is a no-op rewrite, so the path is forwarded verbatim.
      rewritePrefix: upstream.prefix,
    });
  }

  return app;
}

async function main() {
  const app = await buildGateway();
  const port = Number(process.env.API_GATEWAY_PORT ?? 4000);
  await app.listen({ port, host: '0.0.0.0' });
  console.log(`🚀 API Gateway Live on :${port}`);
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
