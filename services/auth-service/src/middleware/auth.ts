import type { FastifyReply, FastifyRequest } from 'fastify';
import { resolveJwtSecret, verifyAccessToken } from '@partspeddle/auth';
import type { JwtPayload } from '@partspeddle/auth';

const jwtConfig = {
  // Throws in production when JWT_SECRET is unset instead of silently signing
  // with a secret that is published in this repository.
  secret: resolveJwtSecret(),
  accessTokenTtl: process.env.JWT_ACCESS_EXPIRY ?? '15m',
  refreshTokenTtl: process.env.JWT_REFRESH_EXPIRY ?? '7d',
  issuer: 'partspeddle',
};

declare module 'fastify' {
  interface FastifyRequest {
    user?: JwtPayload;
  }
}

export async function requireAuth(request: FastifyRequest, reply: FastifyReply) {
  const header = request.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    return reply.status(401).send({ error: 'Missing token', code: 'UNAUTHORIZED' });
  }

  const token = header.slice(7);

  try {
    const payload = await verifyAccessToken(token, jwtConfig);
    request.user = payload;
  } catch {
    return reply.status(401).send({ error: 'Invalid token', code: 'UNAUTHORIZED' });
  }
}

export function requireRole(...roles: Array<'BUYER' | 'SELLER' | 'ADMIN'>) {
  return async function (request: FastifyRequest, reply: FastifyReply) {
    if (!request.user) {
      return reply.status(401).send({ error: 'Unauthenticated', code: 'UNAUTHORIZED' });
    }
    if (!roles.includes(request.user.role)) {
      return reply.status(403).send({ error: 'Forbidden', code: 'FORBIDDEN' });
    }
  };
}
