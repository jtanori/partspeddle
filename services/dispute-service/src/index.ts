import type { FastifyInstance } from 'fastify';
import { loadEnv } from '@partspeddle/config';
import { buildServiceApp, resolvePort } from '@partspeddle/config/service';
import { createRequireAuth } from '@partspeddle/auth/fastify';
import { createLogger } from '@partspeddle/logger';
import { disputeRoutes } from './routes/claims';

/**
 * Dispute service — intake and lookup for escrow-freezing claims.
 *
 * `disputeRoutes` uses `request.user.sub` to prove the caller is the order's
 * buyer, so it must be mounted behind auth.
 */
const routes = async (scope: FastifyInstance) => {
  await scope.register(disputeRoutes);
};

export function buildDisputeApp() {
  return buildServiceApp({
    name: 'dispute-service',
    portVar: 'DISPUTE_SERVICE_PORT',
    defaultPort: 4007,
    prefix: '/api/v1/disputes',
    routes,
    preHandler: createRequireAuth(),
  });
}

const logger = createLogger('dispute-service');

async function main() {
  // Fail fast on missing/malformed configuration instead of surfacing a
  // confusing 500 on the first request. Validation lives here rather than
  // at module scope so importing this file (tests) never requires env.
  loadEnv();

  const port = resolvePort('DISPUTE_SERVICE_PORT', 4007);
  const app = buildDisputeApp();
  await app.listen({ port, host: '0.0.0.0' });
  logger.info({ port }, '⚖️  Dispute service listening');
}

if (require.main === module) {
  main().catch((err) => {
    logger.error(err, 'Fatal error');
    process.exit(1);
  });
}
