import {
  hashPassword,
  verifyPassword,
  signAccessToken,
  generateToken,
  hashToken,
  generateRefreshTokenExpiry,
} from '@partspeddle/auth';
import { resolveJwtSecret } from '@partspeddle/auth';
import type { TokenPair, JwtPayload } from '@partspeddle/auth';
import type { Logger } from '@partspeddle/logger';
import type { RegisterBuyer, RegisterSeller, Login } from '@partspeddle/validators';
import type { AuthRepository, BuyerProfileRecord, UserRecord } from './repository';
import { createHash } from 'node:crypto';
import { performance } from 'node:perf_hooks';

export interface AuthContext {
  ip?: string;
  userAgent?: string;
}

/** Sends transactional email. Injected so tests can assert on the outbox. */
export type EmailDispatcher = (email: {
  to: string;
  subject: string;
  body: string;
}) => Promise<void>;

export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_MINUTES = 15;

const VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const PASSWORD_RESET_TTL_MS = 60 * 60 * 1000; // 1 hour

// Every rejected login is padded out to this, per login.feature:34. Work
// equalisation (#20) makes the two paths cost the same; this makes the whole
// response cost the same regardless of how fast that work happened to be.
const LOGIN_REJECTION_FLOOR_MS = 100;

/** Dummy Argon2id hash used to keep unknown-email logins constant-time. */
const DUMMY_HASH =
  '$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHR2YWx1ZQ$3g2n1lmN0VQ0v0i8dQe8fQ1o5nQ8mQx8dQe8fQ1o5nQ';

export class AuthServiceError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 400,
  ) {
    super(message);
    this.name = 'AuthServiceError';
  }
}

export interface AuthServiceOptions {
  jwtSecret?: string;
  accessTokenTtl?: string;
  refreshTokenTtl?: string;
  issuer?: string;
  webUrl?: string;
  email?: EmailDispatcher;
  now?: () => Date;
}

export class AuthService {
  private readonly jwtConfig: {
    secret: string;
    accessTokenTtl: string;
    refreshTokenTtl: string;
    issuer: string;
  };
  private readonly webUrl: string;
  private readonly email: EmailDispatcher;
  private readonly now: () => Date;

  constructor(
    private readonly repo: AuthRepository,
    private readonly logger: Logger,
    options: AuthServiceOptions = {},
  ) {
    this.jwtConfig = {
      // An explicit option (tests) wins; otherwise resolveSecret throws in
      // production when JWT_SECRET is unset.
      secret: options.jwtSecret ?? resolveJwtSecret(),
      accessTokenTtl: options.accessTokenTtl ?? process.env.JWT_ACCESS_EXPIRY ?? '15m',
      refreshTokenTtl: options.refreshTokenTtl ?? process.env.JWT_REFRESH_EXPIRY ?? '7d',
      issuer: options.issuer ?? 'partspeddle',
    };
    this.webUrl = options.webUrl ?? process.env.WEB_URL ?? 'http://localhost:3000';
    this.email =
      options.email ??
      (async (mail) => {
        // Lazy import keeps nodemailer out of the unit-test path.
        const { sendEmail } = await import('../email/sender');
        await sendEmail(mail);
      });
    this.now = options.now ?? (() => new Date());
  }

  // ─── Registration ──────────────────────────────────

  async registerBuyer(input: RegisterBuyer, context: AuthContext) {
    await this.assertEmailAvailable(input.email);

    const passwordHash = await hashPassword(input.password);

    const user = await this.repo.createUser({
      email: input.email,
      passwordHash,
      role: 'BUYER',
      country: input.country,
      preferredLang: input.preferredLang,
      buyerProfile: {
        userId: '',
        firstName: input.firstName,
        lastName: input.lastName,
      },
    });

    await this.audit(user.id, 'USER_REGISTERED', context);
    await this.sendVerificationEmail(user, input.email, input.preferredLang);

    return { userId: user.id };
  }

  async registerSeller(input: RegisterSeller, context: AuthContext) {
    await this.assertEmailAvailable(input.email);

    const passwordHash = await hashPassword(input.password);

    const user = await this.repo.createUser({
      email: input.email,
      passwordHash,
      role: 'SELLER',
      country: input.yardCountry,
      preferredLang: input.preferredLang,
      sellerProfile: {
        userId: '',
        businessName: input.businessName,
        businessTaxId: input.businessTaxId ?? null,
        businessPhone: input.businessPhone,
        yardAddressLine1: input.yardAddressLine1,
        yardAddressLine2: input.yardAddressLine2 ?? null,
        yardCity: input.yardCity,
        yardState: input.yardState,
        yardPostalCode: input.yardPostalCode,
        yardCountry: input.yardCountry,
        verificationStatus: 'PENDING',
      },
    });

    await this.audit(user.id, 'SELLER_REGISTERED', context);
    await this.sendVerificationEmail(user, input.email, input.preferredLang);

    return { userId: user.id };
  }

  // ─── Login / sessions ──────────────────────────────

  async login(input: Login, context: AuthContext): Promise<TokenPair> {
    const startedAt = performance.now();
    const user = await this.repo.findUserByEmail(input.email);

    if (!user || user.deletedAt) {
      // Constant-time: hash regardless so unknown emails cost the same.
      await verifyPassword(DUMMY_HASH, input.password);
      // …and record the attempt, because hashing alone was not symmetric: the
      // known-user path also writes twice below (updateUser + audit), which made
      // a rejected login for a registered address measurably slower. Issue #20.
      await this.recordUnknownLogin(input.email, context);
      return this.rejectLogin(startedAt, 'INVALID_CREDENTIALS', 'Invalid email or password', 401);
    }

    if (user.lockedUntil && user.lockedUntil.getTime() > this.now().getTime()) {
      return this.rejectLogin(
        startedAt,
        'ACCOUNT_LOCKED',
        `Account locked until ${user.lockedUntil.toISOString()}`,
        423,
      );
    }

    const valid = await verifyPassword(user.passwordHash, input.password);
    if (!valid) {
      await this.recordFailedLogin(user, context);
      return this.rejectLogin(startedAt, 'INVALID_CREDENTIALS', 'Invalid email or password', 401);
    }

    await this.repo.updateUser(user.id, {
      failedLoginAttempts: 0,
      lockedUntil: null,
      lastLoginAt: this.now(),
      lastLoginIp: context.ip ?? null,
    });

    await this.audit(user.id, 'LOGIN_SUCCESS', context);

    return this.createTokenPair(user, context);
  }

  async refresh(refreshToken: string, context: AuthContext): Promise<TokenPair> {
    const tokenHash = hashToken(refreshToken);
    const session = await this.repo.findSessionByTokenHash(tokenHash);

    if (!session || session.revokedAt || session.expiresAt.getTime() < this.now().getTime()) {
      throw new AuthServiceError('INVALID_TOKEN', 'Invalid or expired refresh token', 401);
    }

    const user = await this.repo.findUserById(session.userId);
    if (!user || user.deletedAt) {
      throw new AuthServiceError('USER_DELETED', 'User no longer exists', 401);
    }

    // Rotate: the presented token is burned before a new one is minted.
    await this.repo.revokeSession(session.id);

    return this.createTokenPair(user, context);
  }

  async logout(refreshToken: string) {
    await this.repo.revokeSessionByTokenHash(hashToken(refreshToken));
  }

  // ─── Email verification ────────────────────────────

  async verifyEmail(token: string) {
    const tokenHash = hashToken(token);
    const record = await this.repo.findVerificationTokenByHash(tokenHash);

    if (!record || record.usedAt || record.expiresAt.getTime() < this.now().getTime()) {
      throw new AuthServiceError('INVALID_TOKEN', 'Invalid or expired verification link', 400);
    }

    await this.repo.updateUser(record.userId, {
      emailVerified: true,
      emailVerifiedAt: this.now(),
    });
    await this.repo.markVerificationTokenUsed(record.id);

    return { userId: record.userId };
  }

  // ─── Password reset ────────────────────────────────

  async requestPasswordReset(email: string, lang: 'EN' | 'ES' | 'FR' = 'EN') {
    // Always resolves — never reveal whether the account exists.
    const user = await this.repo.findUserByEmail(email);
    if (!user || user.deletedAt) {
      this.logger.info({ email }, 'Password reset requested for unknown email');
      return;
    }

    const { raw, hash } = generateToken();

    await this.repo.createPasswordResetToken({
      userId: user.id,
      tokenHash: hash,
      expiresAt: new Date(this.now().getTime() + PASSWORD_RESET_TTL_MS),
    });

    await this.email({
      to: email,
      subject: lang === 'ES' ? 'Restablecer contraseña' : 'Reset your password',
      body: `${this.webUrl}/auth/reset?token=${raw}`,
    });
  }

  async resetPassword(token: string, newPassword: string) {
    const tokenHash = hashToken(token);
    const record = await this.repo.findPasswordResetTokenByHash(tokenHash);

    if (!record || record.usedAt || record.expiresAt.getTime() < this.now().getTime()) {
      throw new AuthServiceError('INVALID_TOKEN', 'Invalid or expired reset link', 400);
    }

    const passwordHash = await hashPassword(newPassword);

    await this.repo.updateUser(record.userId, { passwordHash });
    await this.repo.markPasswordResetTokenUsed(record.id);
    // A password reset invalidates every outstanding session.
    await this.repo.revokeAllSessionsForUser(record.userId);
  }

  // ─── Internals ─────────────────────────────────────

  private async assertEmailAvailable(email: string) {
    const existing = await this.repo.findUserByEmail(email);
    if (existing) {
      throw new AuthServiceError('EMAIL_TAKEN', 'Email is already registered', 409);
    }
  }

  private async createTokenPair(user: UserRecord, context: AuthContext): Promise<TokenPair> {
    const payload: Omit<JwtPayload, 'iat' | 'exp'> = {
      sub: user.id,
      email: user.email,
      role: user.role,
      country: user.country,
    };

    const { token: accessToken, expiresAt: accessTokenExpiresAt } = await signAccessToken(
      payload,
      this.jwtConfig,
    );

    const { raw: refreshToken, hash: refreshTokenHash } = generateToken();
    const refreshTokenExpiresAt = generateRefreshTokenExpiry(this.jwtConfig);

    await this.repo.createSession({
      userId: user.id,
      refreshTokenHash,
      expiresAt: refreshTokenExpiresAt,
      ipAddress: context.ip ?? null,
      userAgent: context.userAgent ?? null,
    });

    return { accessToken, refreshToken, accessTokenExpiresAt, refreshTokenExpiresAt };
  }

  /**
   * Pads a rejected login out to LOGIN_REJECTION_FLOOR_MS, then throws.
   *
   * Covers every rejection — unknown address, deleted account, wrong password,
   * locked account — because any one of them left unpadded is the odd one out,
   * and the odd one out is the signal. Successes are deliberately not padded:
   * a successful login already returns tokens, so its duration reveals nothing
   * the response body does not.
   */
  private async rejectLogin(
    startedAt: number,
    code: string,
    message: string,
    status: number,
  ): Promise<never> {
    const remaining = LOGIN_REJECTION_FLOOR_MS - (performance.now() - startedAt);
    if (remaining > 0) {
      await new Promise((resolve) => setTimeout(resolve, remaining));
    }
    throw new AuthServiceError(code, message, status);
  }

  /**
   * The unknown-user path's two writes, mirroring recordFailedLogin.
   *
   * Symmetry here is the point: with 4ms writes the known-user path used to cost
   * ~8ms more per rejected login, which is a timing oracle for account
   * existence. Measured in tests/security/login-timing.test.ts.
   */
  private async recordUnknownLogin(email: string, context: AuthContext) {
    await this.repo.recordLoginAttempt({
      emailHash: emailDigest(email),
      ipAddress: context.ip ?? null,
      userAgent: context.userAgent ?? null,
    });
    // Same action as a known-user failure; the null user id is what marks it as
    // an attempt against an address that has no account.
    await this.repo.writeAuditLog({
      userId: null,
      action: 'LOGIN_FAILED',
      ipAddress: context.ip ?? null,
      userAgent: context.userAgent ?? null,
    });
  }

  private async recordFailedLogin(user: UserRecord, context: AuthContext) {
    const attempts = user.failedLoginAttempts + 1;

    if (attempts >= MAX_FAILED_ATTEMPTS) {
      const lockedUntil = new Date(this.now().getTime() + LOCKOUT_MINUTES * 60 * 1000);
      await this.repo.updateUser(user.id, {
        failedLoginAttempts: attempts,
        lockedUntil,
      });
      this.logger.warn({ userId: user.id, ip: context.ip }, 'Account locked after failed logins');
    } else {
      await this.repo.updateUser(user.id, { failedLoginAttempts: attempts });
    }

    await this.audit(user.id, 'LOGIN_FAILED', context);
  }

  private async sendVerificationEmail(user: UserRecord, email: string, lang: 'EN' | 'ES' | 'FR') {
    const { raw, hash } = generateToken();

    await this.repo.createVerificationToken({
      userId: user.id,
      tokenHash: hash,
      purpose: 'EMAIL_VERIFICATION',
      expiresAt: new Date(this.now().getTime() + VERIFICATION_TTL_MS),
    });

    await this.email({
      to: email,
      subject: lang === 'ES' ? 'Verifica tu correo' : 'Verify your email',
      body: `${this.webUrl}/auth/verify?token=${raw}`,
    });
  }

  private async audit(userId: string, action: string, context: AuthContext) {
    await this.repo.writeAuditLog({
      userId,
      action,
      ipAddress: context.ip ?? null,
      userAgent: context.userAgent ?? null,
    });
  }

  /**
   * Issue #23: `/me`. This used to be a Prisma query inside the route, which
   * made profile the one thing the repository seam could not see. The rule that
   * the password hash never leaves the service lives here now, beside the other
   * security rules, and the route is a thin adapter.
   */
  async getProfile(userId: string): Promise<Record<string, unknown>> {
    const profile = await this.repo.findProfile(userId);
    if (!profile) {
      throw new AuthServiceError('NOT_FOUND', 'User not found', 404);
    }

    const safe: Record<string, unknown> = { ...profile.user };
    delete safe.passwordHash;
    return { ...safe, buyerProfile: profile.buyerProfile, sellerProfile: profile.sellerProfile };
  }

  /**
   * Issue #23: `/buyer`. `preferredLang` is a `User` column and the rest is
   * buyer-profile data, so the split happens in the repository — the route no
   * longer knows which table owns which field.
   */
  async updateBuyerProfile(
    userId: string,
    body: Record<string, unknown> & { preferredLang?: 'EN' | 'ES' },
  ): Promise<BuyerProfileRecord> {
    // Resolve before writing anything. `preferredLang` is a `User` column, and
    // committing it before discovering that there is no buyer profile left a
    // seller's account half-updated behind a 500 (#23 review, round 2).
    const existing = await this.repo.findProfile(userId);
    if (!existing) {
      throw new AuthServiceError('NOT_FOUND', 'User not found', 404);
    }
    if (!existing.buyerProfile) {
      throw new AuthServiceError('NOT_FOUND', 'Buyer profile not found', 404);
    }

    const { preferredLang, ...profile } = body;
    const updated = await this.repo.updateBuyerProfile(userId, { preferredLang, profile });
    if (!updated) {
      // The profile was deleted between the check above and the write.
      throw new AuthServiceError('NOT_FOUND', 'Buyer profile not found', 404);
    }
    return updated;
  }
}

/**
 * Stable digest of an address, for correlating repeated failed logins without
 * storing the address itself. Not a privacy guarantee on its own — an email
 * address is guessable, so a digest of one is still personal data; it is here to
 * avoid keeping raw inputs, and the table needs a retention policy (#20).
 */
function emailDigest(email: string): string {
  return createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
}
