import { loadEnv } from '@partspeddle/config';
import { buildServiceApp, resolvePort } from '@partspeddle/config/service';
import { createRequireAuth } from '@partspeddle/auth/fastify';
import { createLogger } from '@partspeddle/logger';
import { checkoutRoutes } from './routes/checkout';
import { payoutRoutes } from './routes/payouts';

/**
 * Payment service — checkout, escrow and border-scan payouts.
 *
 * Every route here moves money, so the whole `/api/v1/payments` scope sits
 * behind a bearer-token check. `createRequireAuth` also honours `x-user-id`
 * when `ALLOW_HEADER_AUTH=1`, which is how internal calls authenticate behind
 * the gateway in local dev; that toggle must stay off in production.
 */
const routes = async (scope: Parameters<Parameters<typeof buildServiceApp>[0]['routes']>[0]) => {
  await scope.register(checkoutRoutes);
  await scope.register(payoutRoutes);
};

export function buildPaymentApp() {
  return buildServiceApp({
    name: 'payment-service',
    portVar: 'PAYMENT_SERVICE_PORT',
    defaultPort: 4005,
    prefix: '/api/v1/payments',
    routes,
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
