import type {
  FastifyBaseLogger,
  FastifyInstance,
  RawReplyDefaultExpression,
  RawRequestDefaultExpression,
  RawServerDefault,
} from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { PrismaClient } from '@prisma/client';
import type { Logger } from '@partspeddle/logger';
import type { JwtPayload } from '@partspeddle/auth';

/**
 * The Zod-aware Fastify instance used throughout the auth service.
 *
 * Route bodies are validated by `validatorCompiler`, and the resulting
 * `request.body` is inferred from the Zod schema rather than `unknown`.
 */
export type ZodFastifyInstance = FastifyInstance<
  RawServerDefault,
  RawRequestDefaultExpression<RawServerDefault>,
  RawReplyDefaultExpression<RawServerDefault>,
  FastifyBaseLogger,
  ZodTypeProvider
>;

declare module 'fastify' {
  interface FastifyInstance {
    prisma: PrismaClient;
    logger: Logger;
  }

  interface FastifyRequest {
    user?: JwtPayload;
  }
}
