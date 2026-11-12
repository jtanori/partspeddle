import Fastify from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import cookie from '@fastify/cookie';
import { serializerCompiler, validatorCompiler, ZodTypeProvider } from 'fastify-type-provider-zod';
import { PrismaClient } from '@prisma/client';
import { createLogger } from '@partspeddle/logger';
import { resolveCookieSecret } from '@partspeddle/auth';
import { registerRoutes } from './routes';
import { errorHandler } from './middleware/error-handler';
import type { ZodFastifyInstance } from './types';

export async function buildServer(): Promise<ZodFastifyInstance> {
  const logger = createLogger('auth-service');
  const prisma = new PrismaClient();

  const app = Fastify({
    logger: false,
    trustProxy: true,
    bodyLimit: 1024 * 100, // 100 KB — auth payloads are small
  }).withTypeProvider<ZodTypeProvider>() as unknown as ZodFastifyInstance;

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.setErrorHandler(errorHandler(logger));

  // Decorators
  app.decorate('prisma', prisma);
  app.decorate('logger', logger);

  // Plugins
  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(cors, {
    origin: process.env.NODE_ENV === 'production' ? ['https://partspeddle.com'] : true,
    credentials: true,
  });
  await app.register(cookie, {
    // Throws in production when COOKIE_SECRET is unset.
    secret: resolveCookieSecret(),
  });
  await app.register(rateLimit, {
    max: 100,
    timeWindow: '1 minute',
  });

  // Health
  app.get('/health', async () => ({
    status: 'ok',
    service: 'auth-service',
    version: '0.1.0',
  }));

  // Routes
  await registerRoutes(app);

  app.addHook('onClose', async () => {
    await prisma.$disconnect();
  });

  return app;
}
