import { describe, expect, it, vi } from 'vitest';
import { hashToken } from '@partspeddle/auth';
import {
  AuthService,
  AuthServiceError,
  MAX_FAILED_ATTEMPTS,
  LOCKOUT_MINUTES,
} from '../../src/services/auth-service';
import { createInMemoryRepository, type InMemoryRepository } from '../../src/services/repository';

const silentLogger = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
  trace: vi.fn(),
  fatal: vi.fn(),
  child: vi.fn(),
} as never;

function makeService(): { service: AuthService; repo: InMemoryRepository } {
  const repo = createInMemoryRepository();
  const service = new AuthService(repo, silentLogger, {
    email: async (mail) => {
      repo._raw.emails.push(mail);
    },
    jwtSecret: 'test-secret-that-is-at-least-32-chars-long',
  });
  return { service, repo };
}

/**
 * Issue #2 acceptance criteria:
 *   Given a user submitting registration
 *   When password is provided
 *   Then it is hashed using Argon2id before storage
 *   And raw tokens are never persisted in plaintext in the database
 */
describe('password hashing (Issue #2)', () => {
  it('stores an Argon2id hash, never the plaintext password', async () => {
    const { service, repo } = makeService();

    await service.registerBuyer(
      {
        email: 'juan@example.com',
        password: 'SecurePass123!',
        firstName: 'Juan',
        lastName: 'García',
        country: 'US',
        preferredLang: 'ES',
        acceptTerms: true,
      },
      {},
    );

    const stored = repo._raw.users.get('juan@example.com');
    expect(stored).toBeDefined();
    expect(stored!.passwordHash).not.toBe('SecurePass123!');
    expect(stored!.passwordHash).toMatch(/^\$argon2id\$/);
  });

  it('produces a different hash per registration (unique salt)', async () => {
    const { service, repo } = makeService();

    const base = {
      password: 'SamePassword123!',
      firstName: 'A',
      lastName: 'B',
      country: 'US' as const,
      preferredLang: 'EN' as const,
      acceptTerms: true as const,
    };

    await service.registerBuyer({ ...base, email: 'a@example.com' }, {});
    await service.registerBuyer({ ...base, email: 'b@example.com' }, {});

    const a = repo._raw.users.get('a@example.com')!.passwordHash;
    const b = repo._raw.users.get('b@example.com')!.passwordHash;
    expect(a).not.toBe(b);
  });
});

describe('refresh token storage (Issue #2)', () => {
  it('persists only the SHA-256 hash of the refresh token', async () => {
    const { service, repo } = makeService();
    await registerVerifiedBuyer(service, repo);

    const tokens = await service.login(
      { email: 'buyer@example.com', password: 'ValidPass123!' },
      {},
    );

    // The raw token goes to the client...
    expect(tokens.refreshToken).toHaveLength(43); // 32 random bytes, base64url

    // ...but the session table only ever sees the digest.
    const sessions = [...repo._raw.sessions.values()];
    expect(sessions).toHaveLength(1);
    expect(sessions[0].refreshTokenHash).toBe(hashToken(tokens.refreshToken));
    expect(sessions[0].refreshTokenHash).not.toBe(tokens.refreshToken);
    expect(JSON.stringify(sessions)).not.toContain(tokens.refreshToken);
  });

  it('stores only the SHA-256 hash of verification tokens', async () => {
    const { service, repo } = makeService();

    await service.registerBuyer(
      {
        email: 'new@example.com',
        password: 'SecurePass123!',
        firstName: 'A',
        lastName: 'B',
        country: 'US',
        preferredLang: 'EN',
        acceptTerms: true,
      },
      {},
    );

    const token = [...repo._raw.verificationTokens.values()][0];
    expect(token.tokenHash).toMatch(/^[a-f0-9]{64}$/); // sha256 hex
    expect(repo._raw.emails[0].body).not.toContain(token.tokenHash);
  });

  it('rotates the refresh token on every use', async () => {
    const { service, repo } = makeService();
    await registerVerifiedBuyer(service, repo);

    const first = await service.login(
      { email: 'buyer@example.com', password: 'ValidPass123!' },
      {},
    );
    const second = await service.refresh(first.refreshToken, {});

    expect(second.refreshToken).not.toBe(first.refreshToken);

    // The old token is revoked and cannot be replayed.
    await expect(service.refresh(first.refreshToken, {})).rejects.toMatchObject({
      code: 'INVALID_TOKEN',
    });
  });

  it('rejects an unknown refresh token', async () => {
    const { service, repo } = makeService();

    await expect(service.refresh('not-a-real-token-value', {})).rejects.toBeInstanceOf(
      AuthServiceError,
    );
  });

  it('revokes the session on logout', async () => {
    const { service, repo } = makeService();
    await registerVerifiedBuyer(service, repo);

    const tokens = await service.login(
      { email: 'buyer@example.com', password: 'ValidPass123!' },
      {},
    );

    await service.logout(tokens.refreshToken);

    await expect(service.refresh(tokens.refreshToken, {})).rejects.toMatchObject({
      code: 'INVALID_TOKEN',
    });
  });
});

describe('account lockout (Issue #2)', () => {
  it('locks the account after 5 failed attempts for 15 minutes', async () => {
    const { service, repo } = makeService();
    await registerVerifiedBuyer(service, repo);

    expect(MAX_FAILED_ATTEMPTS).toBe(5);
    expect(LOCKOUT_MINUTES).toBe(15);

    for (let attempt = 1; attempt <= MAX_FAILED_ATTEMPTS; attempt++) {
      await expect(
        service.login({ email: 'buyer@example.com', password: 'WrongPass123!' }, {}),
      ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS', status: 401 });
    }

    const user = repo._raw.users.get('buyer@example.com')!;
    expect(user.failedLoginAttempts).toBe(MAX_FAILED_ATTEMPTS);
    expect(user.lockedUntil).toBeInstanceOf(Date);

    const lockMs = user.lockedUntil!.getTime() - Date.now();
    expect(lockMs).toBeGreaterThan(14 * 60 * 1000);
    expect(lockMs).toBeLessThanOrEqual(15 * 60 * 1000);
  });

  it('returns 423 while locked, even with the correct password', async () => {
    const { service, repo } = makeService();
    await registerVerifiedBuyer(service, repo);

    for (let i = 0; i < MAX_FAILED_ATTEMPTS; i++) {
      await service.login({ email: 'buyer@example.com', password: 'Wrong!' }, {}).catch(() => {});
    }

    await expect(
      service.login({ email: 'buyer@example.com', password: 'ValidPass123!' }, {}),
    ).rejects.toMatchObject({ code: 'ACCOUNT_LOCKED', status: 423 });
  });

  it('allows login again once the lock expires and resets the counter', async () => {
    const { service, repo } = makeService();
    await registerVerifiedBuyer(service, repo);

    for (let i = 0; i < MAX_FAILED_ATTEMPTS; i++) {
      await service.login({ email: 'buyer@example.com', password: 'Wrong!' }, {}).catch(() => {});
    }

    // Time travel past the 15-minute cooldown.
    repo._raw.users.get('buyer@example.com')!.lockedUntil = new Date(Date.now() - 1000);

    const tokens = await service.login(
      { email: 'buyer@example.com', password: 'ValidPass123!' },
      {},
    );

    expect(tokens.accessToken).toBeTruthy();
    expect(repo._raw.users.get('buyer@example.com')!.failedLoginAttempts).toBe(0);
    expect(repo._raw.users.get('buyer@example.com')!.lockedUntil).toBeNull();
  });

  it('does not leak whether an email exists', async () => {
    const { service, repo } = makeService();

    const unknown = await service
      .login({ email: 'ghost@example.com', password: 'whatever' }, {})
      .catch((e: AuthServiceError) => e);

    expect(unknown).toMatchObject({ code: 'INVALID_CREDENTIALS', status: 401 });
    expect((unknown as Error).message).toBe('Invalid email or password');
  });
});

describe('registration (Issue #2)', () => {
  it('rejects duplicate emails with 409 EMAIL_TAKEN', async () => {
    const { service, repo } = makeService();

    const payload = {
      email: 'dup@example.com',
      password: 'SecurePass123!',
      firstName: 'A',
      lastName: 'B',
      country: 'US' as const,
      preferredLang: 'EN' as const,
      acceptTerms: true as const,
    };

    await service.registerBuyer(payload, {});
    await expect(service.registerBuyer(payload, {})).rejects.toMatchObject({
      code: 'EMAIL_TAKEN',
      status: 409,
    });
  });

  it('creates a seller profile in PENDING verification', async () => {
    const { service, repo } = makeService();

    const { userId } = await service.registerSeller(
      {
        email: 'yard@tjparts.mx',
        password: 'YardPass123!',
        businessName: 'TJ Auto Parts',
        businessPhone: '+526641234567',
        yardAddressLine1: 'Blvd. Agua Caliente 1234',
        yardCity: 'Tijuana',
        yardState: 'BC',
        yardPostalCode: '22014',
        yardCountry: 'MX',
        preferredLang: 'ES',
        acceptTerms: true,
        acceptSellerAgreement: true,
      },
      {},
    );

    const seller = repo._raw.sellerProfiles.get(userId);
    expect(seller).toBeDefined();
    expect(seller!.verificationStatus).toBe('PENDING');
    expect(seller!.businessName).toBe('TJ Auto Parts');
  });

  it('never returns the password hash to the caller', async () => {
    const { service, repo } = makeService();

    const result = await service.registerBuyer(
      {
        email: 'safe@example.com',
        password: 'SecurePass123!',
        firstName: 'A',
        lastName: 'B',
        country: 'US',
        preferredLang: 'EN',
        acceptTerms: true,
      },
      {},
    );

    expect(JSON.stringify(result)).not.toContain('passwordHash');
    expect(JSON.stringify(result)).not.toContain('argon2');
  });
});

describe('password reset (Issue #2)', () => {
  it('does not reveal whether an account exists', async () => {
    const { service, repo } = makeService();

    await expect(service.requestPasswordReset('ghost@example.com')).resolves.toBeUndefined();
    expect(repo._raw.passwordResetTokens.size).toBe(0);
  });

  it('issues a hashed, single-use reset token', async () => {
    const { service, repo } = makeService();
    await registerVerifiedBuyer(service, repo);

    await service.requestPasswordReset('buyer@example.com');

    const [record] = [...repo._raw.passwordResetTokens.values()];
    expect(record.tokenHash).toMatch(/^[a-f0-9]{64}$/);
    expect(record.usedAt).toBeNull();

    const email = repo._raw.emails[repo._raw.emails.length - 1];
    const raw = new URL(email.body).searchParams.get('token')!;
    expect(hashToken(raw)).toBe(record.tokenHash);

    await service.resetPassword(raw, 'BrandNewPass456!');

    await expect(service.resetPassword(raw, 'AnotherPass789!')).rejects.toMatchObject({
      code: 'INVALID_TOKEN',
    });
  });

  it('revokes every session when the password is reset', async () => {
    const { service, repo } = makeService();
    await registerVerifiedBuyer(service, repo);

    const tokens = await service.login(
      { email: 'buyer@example.com', password: 'ValidPass123!' },
      {},
    );

    await service.requestPasswordReset('buyer@example.com');
    const email = repo._raw.emails[repo._raw.emails.length - 1];
    const raw = new URL(email.body).searchParams.get('token')!;
    await service.resetPassword(raw, 'BrandNewPass456!');

    await expect(service.refresh(tokens.refreshToken, {})).rejects.toMatchObject({
      code: 'INVALID_TOKEN',
    });
  });

  it('rejects an expired reset token', async () => {
    const { service, repo } = makeService();
    await registerVerifiedBuyer(service, repo);
    await service.requestPasswordReset('buyer@example.com');

    const [record] = [...repo._raw.passwordResetTokens.values()];
    record.expiresAt = new Date(Date.now() - 1000);

    const email = repo._raw.emails[repo._raw.emails.length - 1];
    const raw = new URL(email.body).searchParams.get('token')!;

    await expect(service.resetPassword(raw, 'BrandNewPass456!')).rejects.toMatchObject({
      code: 'INVALID_TOKEN',
      status: 400,
    });
  });
});

describe('email verification (Issue #2)', () => {
  it('marks the email verified and burns the token', async () => {
    const { service, repo } = makeService();

    await service.registerBuyer(
      {
        email: 'verify@example.com',
        password: 'SecurePass123!',
        firstName: 'A',
        lastName: 'B',
        country: 'US',
        preferredLang: 'EN',
        acceptTerms: true,
      },
      {},
    );

    const email = repo._raw.emails[0];
    const raw = new URL(email.body).searchParams.get('token')!;

    await service.verifyEmail(raw);

    expect(repo._raw.users.get('verify@example.com')!.emailVerified).toBe(true);

    await expect(service.verifyEmail(raw)).rejects.toMatchObject({ code: 'INVALID_TOKEN' });
  });
});

// ─── helpers ──────────────────────────────────────

async function registerVerifiedBuyer(service: AuthService, repo: InMemoryRepository) {
  await service.registerBuyer(
    {
      email: 'buyer@example.com',
      password: 'ValidPass123!',
      firstName: 'Juan',
      lastName: 'García',
      country: 'US',
      preferredLang: 'ES',
      acceptTerms: true,
    },
    {},
  );
  const user = repo._raw.users.get('buyer@example.com')!;
  user.emailVerified = true;
  user.emailVerifiedAt = new Date();
}
