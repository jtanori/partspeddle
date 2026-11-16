import { beforeEach, describe, expect, it, vi } from 'vitest';

// verifyPassword is wrapped rather than replaced: the real Argon2 work still
// runs, and the calls become inspectable. A spy that skipped the work would
// prove nothing about which hash the service chose.
vi.mock('@partspeddle/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@partspeddle/auth')>();
  return { ...actual, verifyPassword: vi.fn(actual.verifyPassword) };
});

import { hashPassword, verifyPassword } from '@partspeddle/auth';
import type { Logger } from '@partspeddle/logger';

import { AuthService, AuthServiceError } from '../../src/services/auth-service';
import { createInMemoryRepository } from '../../src/services/repository';
import type { InMemoryRepository, UserRecord } from '../../src/services/repository';

const KNOWN_EMAIL = 'buyer@example.com';
const CORRECT_PASSWORD = 'CorrectHorse123!';
const WRONG_PASSWORD = 'WrongPassword123!';
const UNKNOWN_EMAIL = 'nobody@example.com';

const logger = {
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  debug: () => undefined,
  child: () => logger,
} as unknown as Logger;

/** Everything in an Argon2 hash that sets the cost: `argon2id$v=19$m=…,t=…,p=…`. */
function costParams(hash: string): string {
  return hash.split('$').slice(1, 4).join('$');
}

interface Rejection {
  code: string;
  message: string;
  status: number;
}

async function rejection(service: AuthService, email: string): Promise<Rejection> {
  try {
    await service.login(
      { email, password: WRONG_PASSWORD },
      { ip: '203.0.113.9', userAgent: 'vitest' },
    );
  } catch (error) {
    const err = error as AuthServiceError;
    return { code: err.code, message: err.message, status: err.status };
  }
  throw new Error(`expected login for ${email} to be rejected`);
}

/**
 * The timing harness in tests/security proves the two failure paths *cost* the
 * same. This proves *why*: that the unknown-address path still spends a real
 * Argon2 verification, on a hash whose cost parameters match a current real
 * hash. Swap DUMMY_HASH for a cheap string and every timing assertion still
 * passes while the enumeration signal returns — this test is the one that
 * fails. Issue #20.
 */
describe('login enumeration resistance (Issue #20)', () => {
  let repo: InMemoryRepository;
  let service: AuthService;
  let storedHash: string;
  let user: UserRecord;

  beforeEach(async () => {
    vi.clearAllMocks();
    repo = createInMemoryRepository();
    storedHash = await hashPassword(CORRECT_PASSWORD);
    user = await repo.createUser({
      email: KNOWN_EMAIL,
      passwordHash: storedHash,
      role: 'BUYER',
      country: 'US',
      preferredLang: 'EN',
    });
    service = new AuthService(repo, logger, {
      jwtSecret: 'unit-test-secret-0123456789abcdef',
      now: () => new Date('2026-01-01T00:00:00Z'),
    });
  });

  it('returns an identical rejection for an unknown address and a wrong password', async () => {
    const unknown = await rejection(service, UNKNOWN_EMAIL);
    const knownWrong = await rejection(service, KNOWN_EMAIL);

    expect(unknown).toEqual(knownWrong);
    expect(unknown.code).toBe('INVALID_CREDENTIALS');
    expect(unknown.status).toBe(401);
  });

  it('verifies exactly once on the unknown path, against a dummy hash', async () => {
    const spy = vi.mocked(verifyPassword);
    await rejection(service, UNKNOWN_EMAIL);

    expect(spy).toHaveBeenCalledTimes(1);
    const [hash, password] = spy.mock.calls[0];
    expect(password).toBe(WRONG_PASSWORD);
    expect(hash).not.toBe(storedHash);
    expect(hash).not.toBe(CORRECT_PASSWORD);
    expect(costParams(hash)).toMatch(/^argon2id\$v=19\$m=\d+,t=\d+,p=\d+$/);
  });

  it('verifies exactly once on the known path, against the stored hash', async () => {
    const spy = vi.mocked(verifyPassword);
    await rejection(service, KNOWN_EMAIL);

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0]).toBe(storedHash);
    expect(spy.mock.calls[0][1]).toBe(WRONG_PASSWORD);
  });

  it('gives the dummy hash the same cost parameters as a current real hash', async () => {
    const spy = vi.mocked(verifyPassword);
    await rejection(service, UNKNOWN_EMAIL);
    const dummyHash = spy.mock.calls[0][0];

    const freshHash = await hashPassword(CORRECT_PASSWORD);
    expect(costParams(dummyHash)).toBe(costParams(freshHash));

    // …and it is a real hash, not a string that makes verification cheap or throw.
    await expect(verifyPassword(dummyHash, WRONG_PASSWORD)).resolves.toBe(false);
    await expect(verifyPassword(dummyHash, CORRECT_PASSWORD)).resolves.toBe(false);
  });

  it('records both failures, and only the known one against a user', async () => {
    await rejection(service, UNKNOWN_EMAIL);
    await rejection(service, KNOWN_EMAIL);

    const failures = repo._raw.auditLogs.filter((entry) => entry.action === 'LOGIN_FAILED');
    expect(failures).toHaveLength(2);
    expect(failures.filter((entry) => entry.userId === null)).toHaveLength(1);
    expect(failures.filter((entry) => entry.userId === user.id)).toHaveLength(1);

    // The unknown attempt is recorded as an attempt, not attributed to a user.
    expect(repo._raw.loginAttempts).toHaveLength(1);
    expect(repo._raw.loginAttempts[0].emailHash).toMatch(/^[0-9a-f]{64}$/);
    expect(repo._raw.loginAttempts[0].emailHash).not.toContain(UNKNOWN_EMAIL);
  });

  it('counts a known failure but does not lock the account', async () => {
    await rejection(service, KNOWN_EMAIL);

    expect(user.failedLoginAttempts).toBe(1);
    expect(user.lockedUntil).toBeNull();
  });

  it('leaves the known account untouched by an unknown-address attempt', async () => {
    await rejection(service, UNKNOWN_EMAIL);

    const after = await repo.findUserByEmail(KNOWN_EMAIL);
    expect(after?.failedLoginAttempts).toBe(0);
    expect(after?.lockedUntil).toBeNull();
  });
});
