import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { authenticateRequest } from './authenticate';
import { signAccessToken } from './jwt';

/**
 * One shared guard for every service.
 *
 * Before this existed each service carried its own copy and only one had the
 * `ALLOW_HEADER_AUTH` opt-in, so the same token was accepted by some services
 * and rejected by others.
 */

const SECRET = 'x'.repeat(48);
const config = {
  secret: SECRET,
  accessTokenTtl: '15m',
  refreshTokenTtl: '7d',
  issuer: 'partspeddle',
};

describe('authenticateRequest', () => {
  beforeEach(() => {
    delete process.env.ALLOW_HEADER_AUTH;
  });

  afterEach(() => {
    delete process.env.ALLOW_HEADER_AUTH;
  });

  it('rejects a request with no Authorization header', async () => {
    const result = await authenticateRequest({ headers: {} }, { secret: SECRET });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(401);
  });

  it('rejects a non-bearer scheme', async () => {
    const result = await authenticateRequest(
      { headers: { authorization: `Basic ${SECRET}` } },
      { secret: SECRET },
    );
    expect(result.ok).toBe(false);
  });

  it('rejects a token signed with the wrong secret', async () => {
    const { token } = await signAccessToken(
      { sub: 'u1', email: 'a@b.c', role: 'BUYER', country: 'MX' },
      { ...config, secret: 'y'.repeat(48) },
    );
    const result = await authenticateRequest(
      { headers: { authorization: `Bearer ${token}` } },
      { secret: SECRET },
    );
    expect(result.ok).toBe(false);
  });

  it('accepts a valid token and exposes userId from sub', async () => {
    const { token } = await signAccessToken(
      { sub: 'u1', email: 'a@b.c', role: 'BUYER', country: 'MX' },
      config,
    );
    const result = await authenticateRequest(
      { headers: { authorization: `Bearer ${token}` } },
      { secret: SECRET },
    );

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.context.userId).toBe('u1');
      // `sub`, not `id` — the routes that read `user.id` got undefined.
      expect(result.context.user.sub).toBe('u1');
    }
  });

  it('ignores x-user-id unless header auth is explicitly enabled', async () => {
    const result = await authenticateRequest(
      { headers: { 'x-user-id': 'admin' } },
      { secret: SECRET },
    );
    expect(result.ok).toBe(false);
  });

  it('honours x-user-id when ALLOW_HEADER_AUTH=1', async () => {
    process.env.ALLOW_HEADER_AUTH = '1';
    const result = await authenticateRequest(
      { headers: { 'x-user-id': 'u2' } },
      { secret: SECRET },
    );

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.context.userId).toBe('u2');
  });

  it('still requires a token when header auth is enabled but no header is sent', async () => {
    process.env.ALLOW_HEADER_AUTH = '1';
    const result = await authenticateRequest({ headers: {} }, { secret: SECRET });
    expect(result.ok).toBe(false);
  });
});
