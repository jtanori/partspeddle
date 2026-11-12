import type { FastifyInstance } from 'fastify';
import { loadEnv } from '@partspeddle/config';
import { buildServiceApp, resolvePort } from '@partspeddle/config/service';
import { createRequireAuth } from '@partspeddle/auth/fastify';
import { createLogger } from '@partspeddle/logger';
import { orderHistoryRoutes } from './routes/history';

/**
 * Order service — buyer and seller order history.
 *
 * Both routes are scoped to the caller's own orders and fail closed when
 * `request.userId` is absent, so the whole prefix is authenticated.
 */
const routes = async (scope: FastifyInstance) => {
  await scope.register(orderHistoryRoutes);
};

export function buildOrderApp() {
  return buildServiceApp({
    name: 'order-service',
    portVar: 'ORDER_SERVICE_PORT',
    defaultPort: 4004,
    prefix: '/api/v1/orders',
    routes,
    preHandler: createRequireAuth(),
  });
}

const logger = createLogger('order-service');

async function main() {
  // Fail fast on missing/malformed configuration instead of surfacing a
  // confusing 500 on the first request. Validation lives here rather than
  // at module scope so importing this file (tests) never requires env.
  loadEnv();

  const port = resolvePort('ORDER_SERVICE_PORT', 4004);
  const app = buildOrderApp();
  await app.listen({ port, host: '0.0.0.0' });
  logger.info({ port }, '🧾 Order service listening');
}

if (require.main === module) {
  main().catch((err) => {
    logger.error(err, 'Fatal error');
    process.exit(1);
  });
}
