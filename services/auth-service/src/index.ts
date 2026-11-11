import { buildServer } from './server';
import { createLogger } from '@partspeddle/logger';

const logger = createLogger('auth-service');

async function main() {
  const port = Number(process.env.AUTH_SERVICE_PORT ?? 4001);
  const server = await buildServer();

  try {
    await server.listen({ port, host: '0.0.0.0' });
    logger.info({ port }, '🔐 Auth service listening');
  } catch (err) {
    logger.error(err);
    process.exit(1);
  }

  // Graceful shutdown
  const signals: NodeJS.Signals[] = ['SIGINT', 'SIGTERM'];
  for (const signal of signals) {
    process.on(signal, async () => {
      logger.info(`Received ${signal}, shutting down...`);
      await server.close();
      process.exit(0);
    });
  }
}

main().catch((err) => {
  logger.error(err, 'Fatal error');
  process.exit(1);
});
