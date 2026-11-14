import { describe, expect, it, vi, beforeEach } from 'vitest';

// Spy on the real verifier: call through so timing/cost behaviour is unchanged,
// but record invocations so the test can prove both failure paths pay for Argon2.
// If the unknown-email path stops calling verifyPassword (dummy removal), the
// unknown-path assertions below fail. This is deterministic — no wall-clock
// threshold — and complements the separate timing harness in
// scripts/measure-login-timing.ts.
vi.mock('@partspeddle/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@partspeddle/auth')>();
  return {
    ...actual,
    verifyPassword: vi.fn(actual.verifyPassword),
  };
});

import { verifyPassword } from '@partspeddle/auth';
import { verify as rawArgon2Verify } from '@node-rs/argon2';
import {
  AuthService,
  AuthServiceError,
  DUMMY_HASH,
  MAX_FAILED_ATTEMPTS,
} from '../../src/services/auth-service';
import { createInMemoryRepository, type InMemoryRepository } from '../../src/services/repository';

const mockedVerify = vi.mocked(verifyPassword);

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

async function registerUnlockedBuyer(service: AuthService, repo: InMemoryRepository) {
  await service.registerBuyer(
    {
      email: 'buyer@example.com',
      password: 'ValidPass123!',
      firstName: 'Juan',
      lastName: 'García',
      country: 'US',
      preferredLang: 'EN',
      acceptTerms: true,
    },
    {},
  );
  const user = repo._raw.users.get('buyer@example.com')!;
  user.emailVerified = true;
  user.emailVerifiedAt = new Date();
  user.failedLoginAttempts = 0;
  user.lockedUntil = null;
  return user;
}

function parseArgon2Params(phc: string): { m: number; t: number; p: number } | null {
  const match = phc.match(/^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$/);
  if (!match) return null;
  return { m: Number(match[1]), t: Number(match[2]), p: Number(match[3]) };
}

async function loginError(
  service: AuthService,
  email: string,
  password: string,
): Promise<AuthServiceError> {
  try {
    await service.login({ email, password }, {});
    throw new Error('login unexpectedly succeeded');
  } catch (error) {
    expect(error).toBeInstanceOf(AuthServiceError);
    return error as AuthServiceError;
  }
}

describe('login enumeration resistance (Issue #20)', () => {
  beforeEach(() => {
    mockedVerify.mockClear();
  });

  it('returns identical INVALID_CREDENTIALS for unknown email and known email with wrong password', async () => {
    const { service, repo } = makeService();
    await registerUnlockedBuyer(service, repo);
    mockedVerify.mockClear();

    const unknown = await loginError(service, 'ghost@example.com', 'WrongPassword123!');
    expect(unknown).toMatchObject({
      code: 'INVALID_CREDENTIALS',
      status: 401,
      message: 'Invalid email or password',
    });

    const knownWrong = await loginError(service, 'buyer@example.com', 'WrongPassword123!');
    expect(knownWrong).toMatchObject({
      code: 'INVALID_CREDENTIALS',
      status: 401,
      message: 'Invalid email or password',
    });

    // Identical observable response: same code, status and message.
    expect({
      code: knownWrong.code,
      status: knownWrong.status,
      message: knownWrong.message,
    }).toEqual({ code: unknown.code, status: unknown.status, message: unknown.message });

    // Known user is still unlocked after a single failure.
    const user = repo._raw.users.get('buyer@example.com')!;
    expect(user.failedLoginAttempts).toBe(1);
    expect(user.lockedUntil).toBeNull();
    expect(user.failedLoginAttempts).toBeLessThan(MAX_FAILED_ATTEMPTS);
  });

  it('invokes Argon2 verification on both failure paths (fails if dummy verification is removed)', async () => {
    const { service, repo } = makeService();
    await registerUnlockedBuyer(service, repo);
    mockedVerify.mockClear();

    // Unknown email must still pay for a verification.
    await loginError(service, 'ghost@example.com', 'WrongPassword123!');
    expect(mockedVerify).toHaveBeenCalledTimes(1);
    const [dummyHashArg, dummyPasswordArg] = mockedVerify.mock.calls[0];
    expect(dummyHashArg).toBe(DUMMY_HASH);
    expect(dummyPasswordArg).toBe('WrongPassword123!');
    // The dummy check resolves false (wrong password), it does not throw.
    // mock.results value may be the boolean or a Promise depending on the
    // Vitest version; awaiting handles either.
    expect(await mockedVerify.mock.results[0].value).toBe(false);

    mockedVerify.mockClear();

    // Known email with wrong password must also verify exactly once.
    await loginError(service, 'buyer@example.com', 'WrongPassword123!');
    expect(mockedVerify).toHaveBeenCalledTimes(1);
    const [realHashArg, realPasswordArg] = mockedVerify.mock.calls[0];
    const stored = repo._raw.users.get('buyer@example.com')!;
    expect(realHashArg).toBe(stored.passwordHash);
    expect(realPasswordArg).toBe('WrongPassword123!');
    expect(await mockedVerify.mock.results[0].value).toBe(false);
  });

  it('uses a well-formed dummy hash with comparable Argon2 parameters to a current real hash', async () => {
    const { service, repo } = makeService();
    await registerUnlockedBuyer(service, repo);
    const realHash = repo._raw.users.get('buyer@example.com')!.passwordHash;

    // Both hashes are PHC-encoded Argon2id with the service's current cost parameters.
    const dummyParams = parseArgon2Params(DUMMY_HASH.split('$').slice(0, 4).join('$') + '$');
    // parseArgon2Params expects the prefix; validate full strings start with it.
    expect(DUMMY_HASH.startsWith('$argon2id$v=19$m=19456,t=2,p=1$')).toBe(true);
    expect(realHash.startsWith('$argon2id$v=19$m=19456,t=2,p=1$')).toBe(true);
    expect(dummyParams).toEqual({ m: 19456, t: 2, p: 1 });

    // The dummy hash is accepted by the real Argon2 verifier: raw verify resolves
    // false for a wrong password instead of throwing for a malformed hash.
    // (AuthService's verifyPassword wrapper swallows throws, so the raw call is
    // the discriminating check that the dummy actually costs an Argon2 verification.)
    await expect(rawArgon2Verify(DUMMY_HASH, 'WrongPassword123!')).resolves.toBe(false);
    await expect(rawArgon2Verify(realHash, 'WrongPassword123!')).resolves.toBe(false);
    await expect(rawArgon2Verify(realHash, 'ValidPass123!')).resolves.toBe(true);
  });

  it('treats deleted users like unknown emails (same error, dummy verification)', async () => {
    const { service, repo } = makeService();
    await registerUnlockedBuyer(service, repo);
    repo._raw.users.get('buyer@example.com')!.deletedAt = new Date();
    mockedVerify.mockClear();

    const deleted = await loginError(service, 'buyer@example.com', 'WrongPassword123!');
    expect(deleted).toMatchObject({ code: 'INVALID_CREDENTIALS', status: 401 });
    expect(mockedVerify).toHaveBeenCalledTimes(1);
    expect(mockedVerify.mock.calls[0][0]).toBe(DUMMY_HASH);
  });

  it('documents that locked accounts are distinguishable (423) and out of scope for #20', async () => {
    const { service, repo } = makeService();
    await registerUnlockedBuyer(service, repo);

    for (let i = 0; i < MAX_FAILED_ATTEMPTS; i++) {
      await loginError(service, 'buyer@example.com', 'WrongPassword123!');
    }

    const locked = await loginError(service, 'buyer@example.com', 'ValidPass123!');
    expect(locked).toMatchObject({ code: 'ACCOUNT_LOCKED', status: 423 });

    // Unknown emails never lock: they still return 401 after the same attempts.
    const unknown = await loginError(service, 'ghost@example.com', 'WrongPassword123!');
    expect(unknown).toMatchObject({ code: 'INVALID_CREDENTIALS', status: 401 });
  });
});
