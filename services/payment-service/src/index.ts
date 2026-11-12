import type { FastifyInstance } from 'fastify';
import { loadEnv } from '@partspeddle/config';
import { buildServiceApp, resolvePort } from '@partspeddle/config/service';
import { createRequireAuth } from '@partspeddle/auth/fastify';
import { createLogger } from '@partspeddle/logger';
import { checkoutRoutes } from './routes/checkout';
import { payoutRoutes } from './routes/payouts';

/**
 * Payment service — checkout, escrow and border-scan payouts.
 *
 * The two halves authenticate differently, so they are mounted as separate
 * scopes:
 *
 *  - `checkoutRoutes` is a buyer action and needs a user JWT.
 *  - `payoutRoutes` holds `/border-scan/:orderId`, called by the parcel
 *    company's scanner, which presents a shared `x-scanner-secret` header and
 *    has no user token. Putting that scope behind `createRequireAuth` made
 *    every scan return 401 before `authenticateScanner` ever ran — i.e. no
 *    escrow could ever be released. It authenticates itself, fail-closed.
 *  - `GET /quote` moves no money; it is a pure split calculation.
 */
const checkoutScope = async (scope: FastifyInstance) => {
  await scope.register(checkoutRoutes);
};

const scannerScope = async (scope: FastifyInstance) => {
  await scope.register(payoutRoutes);
};

export function buildPaymentApp() {
  return buildServiceApp({
    name: 'payment-service',
    portVar: 'PAYMENT_SERVICE_PORT',
    defaultPort: 4005,
    prefix: '/api/v1/payments',
    routes: checkoutScope,
    publicRoutes: scannerScope,
    preHandler: createRequireAuth(),
  });
}

const logger = createLogger('payment-service');

async function main() {
  // Fail fast on missing/malformed configuration instead of surfacing a
  // confusing 500 on the first request. Validation lives here rather than
  // at module scope so importing this file (tests) never requires env.
  loadEnv();

  const port = resolvePort('PAYMENT_SERVICE_PORT', 4005);
  const app = buildPaymentApp();
  await app.listen({ port, host: '0.0.0.0' });
  logger.info({ port }, '💳 Payment service listening');
}

if (require.main === module) {
  main().catch((err) => {
    logger.error(err, 'Fatal error');
    process.exit(1);
  });
}
