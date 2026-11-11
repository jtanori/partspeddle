import { randomBytes, createHash } from 'node:crypto';

/**
 * Generates a cryptographically secure random token.
 * Returns both the raw token (to send to user) and its hash (to store).
 * 
 * Never store raw tokens — only the hash. This way, a DB breach
 * doesn't expose active sessions/reset tokens.
 */
export function generateToken(bytes = 32): { raw: string; hash: string } {
  const raw = randomBytes(bytes).toString('base64url');
  const hash = hashToken(raw);
  return { raw, hash };
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Timing-safe token comparison.
 */
export function compareTokens(provided: string, stored: string): boolean {
  const providedHash = hashToken(provided);
  if (providedHash.length !== stored.length) return false;
  
  let result = 0;
  for (let i = 0; i < providedHash.length; i++) {
    result |= providedHash.charCodeAt(i) ^ stored.charCodeAt(i);
  }
  return result === 0;
}
