import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import type { Logger } from '@partspeddle/logger';

export function errorHandler(logger: Logger) {
  return function handler(
    error: FastifyError,
    request: FastifyRequest,
    reply: FastifyReply,
  ) {
    // Zod validation errors
    if (error instanceof ZodError) {
      return reply.status(400).send({
        error: 'Validation failed',
        code: 'VALIDATION_ERROR',
        details: error.flatten(),
      });
    }

    // Rate limit
    if (error.statusCode === 429) {
      return reply.status(429).send({
        error: 'Too many requests',
        code: 'RATE_LIMITED',
      });
    }

    // Known 4xx errors
    if (error.statusCode && error.statusCode < 500) {
      return reply.status(error.statusCode).send({
        error: error.message,
        code: error.code ?? 'CLIENT_ERROR',
      });
    }

    // 5xx — log and redact
    logger.error(
      { err: error, requestId: request.id, url: request.url },
      'Unhandled error',
    );

    return reply.status(500).send({
      error: 'Internal server error',
      code: 'INTERNAL_ERROR',
    });
  };
}
