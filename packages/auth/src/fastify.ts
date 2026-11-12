import type { FastifyReply, FastifyRequest } from 'fastify';
import { authenticateRequest, type AuthOptions } from './authenticate';

declare module 'fastify' {
  interface FastifyRequest {
    user?: { sub: string; email?: string; role?: string; country?: string };
    userId?: string;
  }
}

/**
 * Fastify `preHandler` built on {@link authenticateRequest}.
 *
 * Resolves config per request rather than at module load so tests and hot
 * reloads pick up fresh env values (and so `resolveJwtSecret()` throws at the
 * moment it matters, not at import time).
 */
export function createRequireAuth(options: AuthOptions = {}) {
  return async function requireAuth(request: FastifyRequest, reply: FastifyReply) {
    const result = await authenticateRequest(
      { headers: request.headers as Record<string, string | string[] | undefined> },
      options,
    );

    if (!result.ok) {
      return reply.status(result.status).send(result.body);
    }

    request.user = result.context.user;
    request.userId = result.context.userId;
  };
}

export const requireAuth = createRequireAuth();
