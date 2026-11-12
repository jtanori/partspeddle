import type { FastifyInstance } from 'fastify';
import { loadEnv } from '@partspeddle/config';
import { buildServiceApp, resolvePort } from '@partspeddle/config/service';
import { createRequireAuth } from '@partspeddle/auth/fastify';
import { createLogger } from '@partspeddle/logger';
import { listingRoutes } from './routes/listings';
import { dashboardRoutes } from './routes/dashboard';

/**
 * Listing service — create/read listings plus the seller dashboard.
 *
 * `dashboardRoutes` reads `request.userId`, so it must sit behind the same
 * bearer-token check as the listings themselves. `/health` stays unauthenticated
 * for container probes.
 */
const routes = async (scope: FastifyInstance) => {
  await scope.register(listingRoutes);
  await scope.register(dashboardRoutes);
};

export function buildListingApp() {
  return buildServiceApp({
    name: 'listing-service',
    portVar: 'LISTING_SERVICE_PORT',
    defaultPort: 4003,
    prefix: '/api/v1/listings',
    routes,
    preHandler: createRequireAuth(),
  });
}

const logger = createLogger('listing-service');

async function main() {
  // Fail fast on missing/malformed configuration instead of surfacing a
  // confusing 500 on the first request. Validation lives here rather than
  // at module scope so importing this file (tests) never requires env.
  loadEnv();

  const port = resolvePort('LISTING_SERVICE_PORT', 4003);
  const app = buildListingApp();
  await app.listen({ port, host: '0.0.0.0' });
  logger.info({ port }, '📦 Listing service listening');
}

if (require.main === module) {
  main().catch((err) => {
    logger.error(err, 'Fatal error');
    process.exit(1);
  });
}
