/**
 * Step definitions for the auth-service BDD suite (Issue #18).
 *
 * These drive the *real* server through `buildServer()`, using the same route
 * registration, plugins and error handler as production. Only two things are
 * substituted, both via explicit seams:
 *
 *   repository  — in-memory instead of Prisma (no Docker, no live database)
 *   authOptions — fixed clock and an email sink, so time-dependent behaviour
 *                 (token expiry, lockout) is deterministic rather than slept
 *
 * Nothing else is stubbed: a step that passes here passed against the wiring we
 * ship. That was the whole point of choosing this seam over a parallel test app.
 */
import { After, Before, Given, setDefaultTimeout, Then, When } from '@cucumber/cucumber';
import type { DataTable } from '@cucumber/cucumber';
import { hashPassword } from '@partspeddle/auth';
import { buildServer } from '../../../src/server';
import {
  createInMemoryRepository,
  type InMemoryRepository,
} from '../../../src/services/repository';
import type { UserRecord } from '../../../src/services/repository';
import type { ZodFastifyInstance } from '../../../src/types';

setDefaultTimeout(30_000);

const DEFAULT_PASSWORD = 'ValidPass123!';

let app: ZodFastifyInstance;
let repo: InMemoryRepository;
let clock: { now: Date };
let response: { status: number; json: Record<string, unknown>; durationMs: number } | undefined;
let resetToken: string | undefined;
let resetDurations: number[] = [];
let sessionsBeforeReset: string[] = [];
let lastSeededEmail: string | undefined;

/** Send a request through the app's own routing, plugins and error handler. */
async function send(
  method: 'GET' | 'POST',
  url: string,
  payload?: unknown,
): Promise<{ status: number; json: Record<string, unknown>; durationMs: number }> {
  const started = performance.now();
  const reply = await app.inject({ method, url, payload: payload as never });
  const durationMs = performance.now() - started;

  let json: Record<string, unknown> = {};
  try {
    json = reply.body ? (JSON.parse(reply.body) as Record<string, unknown>) : {};
  } catch {
    json = { raw: reply.body };
  }

  response = { status: reply.statusCode, json, durationMs };
  return response;
}

function userByEmail(email: string): UserRecord | undefined {
  return [...repo._raw.users.values()].find((user) => user.email === email);
}

function emailsSent(): unknown[] {
  return repo._raw.emails;
}

/**
 * Registration tables are `field | value` (a vertical list); login tables use
 * the first row as a header (a single horizontal row). `rowsHash()` silently
 * misreads the vertical form by treating the first *field* as a header, which
 * produced "Invalid email address / password Required" — so both shapes are
 * handled explicitly here.
 */
function tableToObject(table: DataTable): Record<string, string> {
  const rows = table.hashes();
  const first = rows[0];
  if (first && first.field !== undefined && first.value !== undefined) {
    return Object.fromEntries(rows.map((row) => [row.field!, row.value!]));
  }
  return first ?? {};
}

function buyerPayload(overrides: Record<string, string> = {}) {
  const merged: Record<string, string> = {
    email: 'juan@example.com',
    password: DEFAULT_PASSWORD,
    firstName: 'Juan',
    lastName: 'García',
    country: 'US',
    preferredLang: 'EN',
    acceptTerms: 'true',
    ...overrides,
  };

  return {
    ...merged,
    acceptTerms: merged.acceptTerms === 'true',
  };
}

async function seedVerifiedUser(
  email: string,
  password = DEFAULT_PASSWORD,
  role: 'BUYER' | 'SELLER' = 'BUYER',
) {
  lastSeededEmail = email;
  const passwordHash = await hashPassword(password);
  const user = await repo.createUser({
    email,
    passwordHash,
    role,
    country: 'US',
    preferredLang: 'EN',
    buyerProfile: { userId: '', firstName: 'Test', lastName: 'User' },
  });

  // The repository interface has no "mark verified" method; the double is ours
  // to write to, and doing it here keeps production API unchanged.
  user.emailVerified = true;
  user.emailVerifiedAt = clock.now;
  return user;
}

Before({ tags: 'not @workflow' }, async () => {
  repo = createInMemoryRepository();
  clock = { now: new Date('2026-01-01T00:00:00.000Z') };
  response = undefined;
  resetToken = undefined;
  resetDurations = [];
  sessionsBeforeReset = [];

  app = await buildServer({
    repository: repo,
    authOptions: {
      jwtSecret: 'bdd-secret-that-is-at-least-32-chars-long',
      email: async (mail) => {
        repo._raw.emails.push(mail);
      },
      now: () => clock.now,
    },
  });
  await app.ready();
});

After({ tags: 'not @workflow' }, async () => {
  await app.close();
});

// ─── Background ──────────────────────────────────────────────────────────────

Given('the auth service is running', () => {
  if (!app) throw new Error('the app was not built in the Before hook');
});

Given('the database is empty', () => {
  if (repo._raw.users.size !== 0) {
    throw new Error(`expected an empty database, found ${repo._raw.users.size} user(s)`);
  }
});

// ─── Registration ────────────────────────────────────────────────────────────

When('I submit a buyer registration with:', async (table: DataTable) => {
  await send('POST', '/api/v1/auth/register/buyer', buyerPayload(tableToObject(table)));
});

When('I submit a seller registration with:', async (table: DataTable) => {
  const fields = tableToObject(table);
  await send('POST', '/api/v1/auth/register/seller', {
    ...fields,
    acceptTerms: fields.acceptTerms === 'true',
    acceptSellerAgreement: fields.acceptSellerAgreement === 'true',
  });
});

When('I submit a buyer registration with email {string}', async (email: string) => {
  await send('POST', '/api/v1/auth/register/buyer', buyerPayload({ email }));
});

When('I submit a buyer registration with password {string}', async (password: string) => {
  await send('POST', '/api/v1/auth/register/buyer', buyerPayload({ password }));
});

Then('a verification email should be sent to {string}', (email: string) => {
  const found = emailsSent().some((mail) => JSON.stringify(mail).includes(email));
  if (!found)
    throw new Error(`no verification email for ${email}; sent: ${JSON.stringify(emailsSent())}`);
});

Given('a user exists with email {string}', async (email: string) => {
  const passwordHash = await hashPassword(DEFAULT_PASSWORD);
  await repo.createUser({
    email,
    passwordHash,
    role: 'BUYER',
    country: 'US',
    preferredLang: 'EN',
    buyerProfile: { userId: '', firstName: 'Existing', lastName: 'User' },
  });
});

Then('the user should exist with email {string}', (email: string) => {
  if (!userByEmail(email)) throw new Error(`no user with email ${email}`);
});

Then("the user's email should not yet be verified", () => {
  const user = [...repo._raw.users.values()][0];
  if (!user) throw new Error('no user');
  if (user.emailVerified) throw new Error('expected the email to be unverified');
});

Then('the seller profile should have verification status {string}', (status: string) => {
  const profiles = [...repo._raw.sellerProfiles.values()];
  if (profiles.length === 0) throw new Error('no seller profile was created');
  if (profiles[0]!.verificationStatus !== status) {
    throw new Error(`expected ${status}, got ${profiles[0]!.verificationStatus}`);
  }
});

// ─── Shared assertions ───────────────────────────────────────────────────────

Then('the response status should be {int}', (expected: number) => {
  if (!response) throw new Error('no request was made');
  if (response.status !== expected) {
    throw new Error(
      `expected ${expected}, got ${response.status}: ${JSON.stringify(response.json)}`,
    );
  }
});

Then('the response code should be {string}', (expected: string) => {
  if (!response) throw new Error('no request was made');
  if (response.json.code !== expected) {
    throw new Error(`expected code ${expected}, got ${JSON.stringify(response.json)}`);
  }
});

// ─── Login ───────────────────────────────────────────────────────────────────

Given('a verified user exists:', async (table: DataTable) => {
  for (const row of table.hashes()) {
    await seedVerifiedUser(row.email!, row.password!);
  }
});

Given('a verified user exists with email {string}', async (email: string) => {
  await seedVerifiedUser(email);
});

When('I submit login with:', async (table: DataTable) => {
  const fields = tableToObject(table);
  await send('POST', '/api/v1/auth/login', fields);
});

Then('the response should contain an {string}', (field: string) => {
  const value = response?.json[field];
  if (!value) throw new Error(`response has no "${field}": ${JSON.stringify(response?.json)}`);
});

Then('the response should contain a {string}', (field: string) => {
  const value = response?.json[field];
  if (!value) throw new Error(`response has no "${field}": ${JSON.stringify(response?.json)}`);
});

Then("the user's {string} should be updated", (field: string) => {
  const user = [...repo._raw.users.values()][0];
  if (!user) throw new Error('no user');
  const value = (user as unknown as Record<string, unknown>)[field];
  if (!value) throw new Error(`expected ${field} to be set, got ${String(value)}`);
});

When(
  'I submit {int} login attempts with wrong password for {string}',
  async (count: number, email: string) => {
    for (let attempt = 0; attempt < count; attempt += 1) {
      await send('POST', '/api/v1/auth/login', { email, password: 'WrongPassword!' });
    }
  },
);

Then('the user should be locked', () => {
  const user = [...repo._raw.users.values()][0];
  if (!user) throw new Error('no user');
  if (!user.lockedUntil || user.lockedUntil.getTime() <= clock.now.getTime()) {
    throw new Error(`expected the account to be locked, lockedUntil=${String(user.lockedUntil)}`);
  }
});

Then('subsequent login attempts should return {int}', async (expected: number) => {
  const user = [...repo._raw.users.values()][0]!;
  const reply = await send('POST', '/api/v1/auth/login', {
    email: user.email,
    password: DEFAULT_PASSWORD,
  });
  if (reply.status !== expected) {
    throw new Error(`expected ${expected} for a locked account, got ${reply.status}`);
  }
});

Then('the response time should be at least {int}ms', (minimum: number) => {
  if (!response) throw new Error('no request was made');
  if (response.durationMs < minimum) {
    throw new Error(
      `expected >= ${minimum}ms (timing equalisation), got ${response.durationMs.toFixed(1)}ms`,
    );
  }
});

// ─── Password reset ──────────────────────────────────────────────────────────

When('I request a password reset for {string}', async (email: string) => {
  const reply = await send('POST', '/api/v1/auth/password-reset/request', { email });
  resetDurations.push(reply.durationMs);

  const latest = emailsSent().at(-1);
  if (latest) {
    const match = /token=([A-Za-z0-9_.-]+)/.exec(JSON.stringify(latest));
    if (match) resetToken = match[1];
  }
});

Then('a password reset email should be sent to {string}', (email: string) => {
  const found = emailsSent().some((mail) => JSON.stringify(mail).includes(email));
  if (!found) throw new Error(`no reset email for ${email}`);
});

Then('no email should be sent', () => {
  if (emailsSent().length !== 0) {
    throw new Error(`expected no email, got ${JSON.stringify(emailsSent())}`);
  }
});

Then('the response time should be comparable to the existing-user flow', async () => {
  if (resetDurations.length < 2) {
    // The ghost request alone is not a comparison. Take the existing-user
    // baseline now, in this same scenario, against the seeded user.
    if (!lastSeededEmail) throw new Error('no seeded user to take a baseline from');
    await send('POST', '/api/v1/auth/password-reset/request', { email: lastSeededEmail });
    resetDurations.push(response!.durationMs);
  }
  const [existing, ghost] = resetDurations as [number, number];
  const delta = Math.abs(existing - ghost);
  // In-memory both paths are single-digit ms; anything wildly different means
  // the ghost path shortcuts work the real path does, which is the enumeration
  // leak this scenario exists to catch.
  if (delta > 50) {
    throw new Error(
      `timing gap ${delta.toFixed(1)}ms (existing ${existing.toFixed(1)}ms, ghost ${ghost.toFixed(1)}ms)`,
    );
  }
});

Given('a valid password reset token exists for {string}', async (email: string) => {
  // A real session first — otherwise "sessions were revoked" is vacuous.
  await send('POST', '/api/v1/auth/login', { email, password: DEFAULT_PASSWORD });
  sessionsBeforeReset = [...repo._raw.sessions.values()]
    .filter((session) => !session.revokedAt)
    .map((session) => session.id);

  if (sessionsBeforeReset.length === 0) {
    throw new Error('no live session to revoke — the revocation assertion would be vacuous');
  }

  await send('POST', '/api/v1/auth/password-reset/request', { email });
  const latest = emailsSent().at(-1);
  const match = latest ? /token=([A-Za-z0-9_.-]+)/.exec(JSON.stringify(latest)) : null;
  if (!match) throw new Error('reset email contained no token');
  resetToken = match[1];
});

Given('an expired password reset token exists', async () => {
  const user = [...repo._raw.users.values()][0];
  if (!user) throw new Error('no user');
  await send('POST', '/api/v1/auth/password-reset/request', { email: user.email });
  const latest = emailsSent().at(-1);
  const match = latest ? /token=([A-Za-z0-9_.-]+)/.exec(JSON.stringify(latest)) : null;
  if (!match) throw new Error('reset email contained no token');
  resetToken = match[1];
  clock.now = new Date(clock.now.getTime() + 48 * 60 * 60 * 1000);
});

When('I submit the token with new password {string}', async (password: string) => {
  if (!resetToken) throw new Error('no reset token was captured');
  await send('POST', '/api/v1/auth/password-reset/confirm', {
    token: resetToken,
    newPassword: password,
  });
});

When('I submit the expired token', async () => {
  if (!resetToken) throw new Error('no reset token was captured');
  await send('POST', '/api/v1/auth/password-reset/confirm', {
    token: resetToken,
    newPassword: 'NewSecure123!',
  });
});

Then('I should be able to login with {string}', async (password: string) => {
  const user = [...repo._raw.users.values()][0]!;
  const reply = await send('POST', '/api/v1/auth/login', { email: user.email, password });
  if (reply.status !== 200) {
    throw new Error(
      `login with the new password returned ${reply.status}: ${JSON.stringify(reply.json)}`,
    );
  }
});

Then('all existing sessions for the user should be revoked', () => {
  if (sessionsBeforeReset.length === 0) {
    throw new Error('no pre-reset sessions were recorded — assertion would be vacuous');
  }
  for (const id of sessionsBeforeReset) {
    const session = repo._raw.sessions.get(id);
    if (session && !session.revokedAt) {
      throw new Error(`session ${id} survived the password reset`);
    }
  }
});
