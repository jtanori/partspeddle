import { describe, it, expect } from 'vitest';
import { signAccessToken, verifyAccessToken } from './jwt';

const config = {
  secret: 'test-secret-that-is-at-least-32-chars-long',
  accessTokenTtl: '15m',
  refreshTokenTtl: '7d',
  issuer: 'partspeddle-test',
};

describe('JWT access tokens', () => {
  it('signs and verifies a token', async () => {
    const { token } = await signAccessToken(
      {
        sub: 'user-123',
        email: 'test@example.com',
        role: 'BUYER',
        country: 'US',
      },
      config,
    );

    const payload = await verifyAccessToken(token, config);
    expect(payload.sub).toBe('user-123');
    expect(payload.email).toBe('test@example.com');
    expect(payload.role).toBe('BUYER');
  });

  it('rejects token with wrong secret', async () => {
    const { token } = await signAccessToken(
      { sub: 'u1', email: 'a@b.com', role: 'BUYER', country: 'US' },
      config,
    );

    await expect(
      verifyAccessToken(token, { ...config, secret: 'different-secret-also-long-enough' }),
    ).rejects.toThrow();
  });
});
