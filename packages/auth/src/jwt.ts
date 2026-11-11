import { SignJWT, jwtVerify } from 'jose';
import type { JwtPayload, TokenPair } from './types';

export interface JwtConfig {
  secret: string;
  accessTokenTtl: string;  // "15m"
  refreshTokenTtl: string; // "7d"
  issuer: string;
}

function parseExpiry(ttl: string): number {
  const match = ttl.match(/^(\d+)([smhd])$/);
  if (!match) throw new Error(`Invalid TTL format: ${ttl}`);
  const [, num, unit] = match;
  const n = parseInt(num, 10);
  const multipliers: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 };
  return n * multipliers[unit];
}

export async function signAccessToken(
  payload: Omit<JwtPayload, 'iat' | 'exp'>,
  config: JwtConfig,
): Promise<{ token: string; expiresAt: Date }> {
  const secret = new TextEncoder().encode(config.secret);
  const ttlSeconds = parseExpiry(config.accessTokenTtl);
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000);

  const token = await new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setIssuer(config.issuer)
    .setExpirationTime(config.accessTokenTtl)
    .setSubject(payload.sub)
    .sign(secret);

  return { token, expiresAt };
}

export async function verifyAccessToken(
  token: string,
  config: JwtConfig,
): Promise<JwtPayload> {
  const secret = new TextEncoder().encode(config.secret);
  const { payload } = await jwtVerify(token, secret, {
    issuer: config.issuer,
  });
  return payload as unknown as JwtPayload;
}

export function generateRefreshTokenExpiry(config: JwtConfig): Date {
  const ttlSeconds = parseExpiry(config.refreshTokenTtl);
  return new Date(Date.now() + ttlSeconds * 1000);
}
