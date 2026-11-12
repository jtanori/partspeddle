import type { FastifyReply, FastifyRequest } from 'fastify';
import { resolveJwtSecret, verifyAccessToken } from '@partspeddle/auth';
import type { JwtPayload } from '@partspeddle/auth';

export interface AuthConfig {
  secret: string;
  issuer: string;
}

export function authConfigFromEnv(): AuthConfig {
  return {
    // Throws in production when JWT_SECRET is unset.
    secret: resolveJwtSecret(),
    issuer: 'partspeddle',
  };
}

declare module 'fastify' {
  interface FastifyRequest {
    user?: JwtPayload;
    userId?: string;
  }
}

/**
 * Verifies the bearer token and exposes `request.userId` to route handlers.
 *
 * `x-user-id` is only trusted when `ALLOW_HEADER_AUTH=1` (local tooling /
 * internal service-to-service calls behind the gateway). It must never be
 * enabled in production, where the gateway forwards the Authorization header.
 */
export function createRequireAuth(config?: AuthConfig) {
  return async function requireAuth(request: FastifyRequest, reply: FastifyReply) {
    const resolved = config ?? authConfigFromEnv();

    if (process.env.ALLOW_HEADER_AUTH === '1') {
      const headerUserId = request.headers['x-user-id'];
      if (typeof headerUserId === 'string' && headerUserId.length > 0) {
        request.userId = headerUserId;
        return;
      }
    }

    const header = request.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      return reply.status(401).send({ error: 'Unauthorized', code: 'UNAUTHORIZED' });
    }

    try {
      const payload = await verifyAccessToken(header.slice(7), {
        secret: resolved.secret,
        issuer: resolved.issuer,
        accessTokenTtl: '15m',
        refreshTokenTtl: '7d',
      });
      request.user = payload;
      request.userId = payload.sub;
    } catch {
      return reply.status(401).send({ error: 'Invalid token', code: 'UNAUTHORIZED' });
    }
  };
}

/** Resolves env config per-request so tests and hot reloads see fresh values. */
export const requireAuth = createRequireAuth();
