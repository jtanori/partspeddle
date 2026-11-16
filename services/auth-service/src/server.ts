import Fastify from 'fastify';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import cookie from '@fastify/cookie';
import { serializerCompiler, validatorCompiler, ZodTypeProvider } from 'fastify-type-provider-zod';
import type { PrismaClient } from '@prisma/client';
import { createLogger } from '@partspeddle/logger';
import { resolveCookieSecret } from '@partspeddle/auth';
import { registerRoutes } from './routes';
import { errorHandler } from './middleware/error-handler';
import type { ZodFastifyInstance } from './types';
import type { AuthRepository } from './services/repository';
import type { AuthServiceOptions } from './services/auth-service';

export interface BuildServerDeps {
  /** Defaults to the Prisma-backed repository. BDD swaps in memory. */
  repository?: AuthRepository;
  /** AuthService overrides (clock, email sink, secrets). */
  authOptions?: AuthServiceOptions;
}

export async function buildServer(deps: BuildServerDeps = {}): Promise<ZodFastifyInstance> {
  const logger = createLogger('auth-service');
  // Only touch Prisma when we actually need a database. When a repository is
  // supplied (BDD, and any future test harness) the service runs with no
  // database, no engine download and no generated client.
  const prisma = deps.repository
    ? ({ $disconnect: async () => undefined } as unknown as PrismaClient)
    : new (await import('@prisma/client')).PrismaClient();
  const repository =
    deps.repository ??
    new (await import('./services/prisma-repository')).PrismaAuthRepository(prisma);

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
  app.decorate('repository', repository);
  app.decorate('authOptions', deps.authOptions ?? {});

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
    if (!deps.repository) await prisma.$disconnect();
  });

  return app;
}
