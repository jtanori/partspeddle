import Fastify from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import { PrismaClient } from '@prisma/client';
import { createLogger } from '@partspeddle/logger';
import {
  serializerCompiler,
  validatorCompiler,
  ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { addressRoutes } from './routes/addresses';
import { savedVehicleRoutes } from './routes/saved-vehicles';
import { sellerRoutes } from './routes/sellers';

const logger = createLogger('user-service');
const prisma = new PrismaClient();

async function main() {
  const app = Fastify({ logger: false }).withTypeProvider<ZodTypeProvider>();
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.decorate('prisma', prisma);
  app.decorate('logger', logger);

  await app.register(helmet);
  await app.register(cors, { origin: true, credentials: true });

  app.get('/health', async () => ({ status: 'ok', service: 'user-service' }));

  await app.register(addressRoutes, { prefix: '/api/v1/addresses' });
  await app.register(savedVehicleRoutes, { prefix: '/api/v1/saved-vehicles' });
  await app.register(sellerRoutes, { prefix: '/api/v1/sellers' });

  const port = Number(process.env.USER_SERVICE_PORT ?? 4002);
  await app.listen({ port, host: '0.0.0.0' });
  logger.info({ port }, '👤 User service listening');
}

declare module 'fastify' {
  interface FastifyInstance {
    prisma: PrismaClient;
    logger: ReturnType<typeof createLogger>;
  }
}

main().catch((err) => {
  logger.error(err);
  process.exit(1);
});
