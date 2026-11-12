import type { JwtPayload } from './types';
import { verifyAccessToken } from './jwt';
import { resolveJwtSecret } from './secrets';

/**
 * Transport-agnostic bearer-token guard shared by every Fastify service.
 *
 * Each service used to carry its own copy of this logic. Copies drift: only
 * one of them had the `ALLOW_HEADER_AUTH` opt-in, so the same token was
 * accepted by some services and rejected by others. Keep the rule in one
 * place so a security change lands everywhere at once.
 */

export interface IncomingRequest {
  headers: Record<string, string | string[] | undefined>;
}

export interface AuthContext {
  user: JwtPayload;
  userId: string;
}

export type AuthResult =
  | { ok: true; context: AuthContext }
  | { ok: false; status: 401; body: { error: string; code: string } };

const UNAUTHORIZED = (error: string): AuthResult => ({
  ok: false,
  status: 401,
  body: { error, code: 'UNAUTHORIZED' },
});

export interface AuthOptions {
  /** Override the JWT secret. Defaults to `resolveJwtSecret()`. */
  secret?: string;
  issuer?: string;
  /**
   * Trust the `x-user-id` header for service-to-service calls. Only honoured
   * when `ALLOW_HEADER_AUTH=1`; never enable that in production.
   */
  allowHeaderAuth?: boolean;
}

/**
 * Resolves the caller's identity, or returns a 401 result.
 *
 * Deliberately returns a value instead of calling `reply.send()` so this can be
 * unit-tested without booting Fastify, and reused outside HTTP.
 */
export async function authenticateRequest(
  request: IncomingRequest,
  options: AuthOptions = {},
): Promise<AuthResult> {
  const allowHeaderAuth = options.allowHeaderAuth ?? process.env.ALLOW_HEADER_AUTH === '1';

  if (allowHeaderAuth) {
    const headerUserId = request.headers['x-user-id'];
    if (typeof headerUserId === 'string' && headerUserId.length > 0) {
      // Synthesised, not verified — hence the opt-in.
      const user = { sub: headerUserId } as JwtPayload;
      return { ok: true, context: { user, userId: headerUserId } };
    }
  }

  const header = request.headers.authorization;
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) {
    return UNAUTHORIZED('Unauthorized');
  }

  try {
    const user = await verifyAccessToken(header.slice(7), {
      secret: options.secret ?? resolveJwtSecret(),
      issuer: options.issuer ?? 'partspeddle',
      accessTokenTtl: '15m',
      refreshTokenTtl: '7d',
    });
    return { ok: true, context: { user, userId: user.sub } };
  } catch {
    return UNAUTHORIZED('Invalid token');
  }
}
