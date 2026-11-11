import { PrismaClient } from '@prisma/client';
import {
  hashPassword,
  verifyPassword,
  signAccessToken,
  generateToken,
  hashToken,
  generateRefreshTokenExpiry,
} from '@partspeddle/auth';
import type { TokenPair, JwtPayload } from '@partspeddle/auth';
import type { Logger } from '@partspeddle/logger';
import type { RegisterBuyer, RegisterSeller, Login } from '@partspeddle/validators';
import { sendEmail } from '../email/sender';

const jwtConfig = {
  secret: process.env.JWT_SECRET ?? 'dev-secret-change-me-in-prod-at-least-32',
  accessTokenTtl: process.env.JWT_ACCESS_EXPIRY ?? '15m',
  refreshTokenTtl: process.env.JWT_REFRESH_EXPIRY ?? '7d',
  issuer: 'partspeddle',
};

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

export class AuthServiceError extends Error {
  constructor(public code: string, message: string, public status = 400) {
    super(message);
  }
}

export class AuthService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly logger: Logger,
  ) {}

  async registerBuyer(input: RegisterBuyer, context: { ip?: string; userAgent?: string }) {
    const existing = await this.prisma.user.findUnique({
      where: { email: input.email },
    });
    if (existing) {
      throw new AuthServiceError('EMAIL_TAKEN', 'Email is already registered', 409);
    }

    const passwordHash = await hashPassword(input.password);

    const user = await this.prisma.user.create({
      data: {
        email: input.email,
        passwordHash,
        role: 'BUYER',
        country: input.country,
        preferredLang: input.preferredLang,
        buyerProfile: {
          create: {
            firstName: input.firstName,
            lastName: input.lastName,
          },
        },
      },
    });

    await this.auditLog(user.id, 'USER_REGISTERED', context);
    await this.sendVerificationEmail(user.id, input.email, input.preferredLang);

    return { userId: user.id };
  }

  async registerSeller(input: RegisterSeller, context: { ip?: string; userAgent?: string }) {
    const existing = await this.prisma.user.findUnique({
      where: { email: input.email },
    });
    if (existing) {
      throw new AuthServiceError('EMAIL_TAKEN', 'Email is already registered', 409);
    }

    const passwordHash = await hashPassword(input.password);

    const user = await this.prisma.user.create({
      data: {
        email: input.email,
        passwordHash,
        role: 'SELLER',
        country: input.yardCountry,
        preferredLang: input.preferredLang,
        sellerProfile: {
          create: {
            businessName: input.businessName,
            businessTaxId: input.businessTaxId,
            businessPhone: input.businessPhone,
            yardAddressLine1: input.yardAddressLine1,
            yardAddressLine2: input.yardAddressLine2,
            yardCity: input.yardCity,
            yardState: input.yardState,
            yardPostalCode: input.yardPostalCode,
            yardCountry: input.yardCountry,
            verificationStatus: 'PENDING',
          },
        },
      },
    });

    await this.auditLog(user.id, 'SELLER_REGISTERED', context);
    await this.sendVerificationEmail(user.id, input.email, input.preferredLang);

    return { userId: user.id };
  }

  async login(input: Login, context: { ip?: string; userAgent?: string }): Promise<TokenPair> {
    const user = await this.prisma.user.findUnique({
      where: { email: input.email },
    });

    if (!user || user.deletedAt) {
      // Constant-time: still hash something to prevent timing attacks
      await verifyPassword('$argon2id$v=19$m=19456,t=2,p=1$fake$fake', input.password);
      throw new AuthServiceError('INVALID_CREDENTIALS', 'Invalid email or password', 401);
    }

    // Check lockout
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new AuthServiceError(
        'ACCOUNT_LOCKED',
        `Account locked until ${user.lockedUntil.toISOString()}`,
        423,
      );
    }

    const valid = await verifyPassword(user.passwordHash, input.password);
    if (!valid) {
      await this.recordFailedLogin(user.id, context);
      throw new AuthServiceError('INVALID_CREDENTIALS', 'Invalid email or password', 401);
    }

    // Reset failed attempts
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: new Date(),
        lastLoginIp: context.ip,
      },
    });

    await this.auditLog(user.id, 'LOGIN_SUCCESS', context);

    return this.createTokenPair(user, context);
  }

  async refresh(
    refreshToken: string,
    context: { ip?: string; userAgent?: string },
  ): Promise<TokenPair> {
    const tokenHash = hashToken(refreshToken);

    const session = await this.prisma.session.findUnique({
      where: { refreshTokenHash: tokenHash },
      include: { user: true },
    });

    if (!session || session.revokedAt || session.expiresAt < new Date()) {
      throw new AuthServiceError('INVALID_TOKEN', 'Invalid or expired refresh token', 401);
    }

    if (session.user.deletedAt) {
      throw new AuthServiceError('USER_DELETED', 'User no longer exists', 401);
    }

    // Rotate: revoke old, issue new
    await this.prisma.session.update({
      where: { id: session.id },
      data: { revokedAt: new Date() },
    });

    return this.createTokenPair(session.user, context);
  }

  async logout(refreshToken: string) {
    const tokenHash = hashToken(refreshToken);
    await this.prisma.session.updateMany({
      where: { refreshTokenHash: tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async verifyEmail(token: string) {
    const tokenHash = hashToken(token);

    const verification = await this.prisma.verificationToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!verification || verification.usedAt || verification.expiresAt < new Date()) {
      throw new AuthServiceError('INVALID_TOKEN', 'Invalid or expired verification link', 400);
    }

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: verification.userId },
        data: { emailVerified: true, emailVerifiedAt: new Date() },
      }),
      this.prisma.verificationToken.update({
        where: { id: verification.id },
        data: { usedAt: new Date() },
      }),
    ]);

    return { userId: verification.userId };
  }

  async requestPasswordReset(email: string, lang: 'EN' | 'ES' | 'FR' = 'EN') {
    // Always return success to prevent email enumeration
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || user.deletedAt) {
      this.logger.info({ email }, 'Password reset requested for non-existent email');
      return;
    }

    const { raw, hash } = generateToken();
    const expiresAt = new Date(Date.now() + 1000 * 60 * 60); // 1 hour

    await this.prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: hash,
        expiresAt,
      },
    });

    await sendEmail({
      to: email,
      subject: lang === 'ES' ? 'Restablecer contraseña' : 'Reset your password',
      body: `${process.env.WEB_URL ?? 'http://localhost:3000'}/auth/reset?token=${raw}`,
    });
  }

  async resetPassword(token: string, newPassword: string) {
    const tokenHash = hashToken(token);

    const reset = await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash },
    });

    if (!reset || reset.usedAt || reset.expiresAt < new Date()) {
      throw new AuthServiceError('INVALID_TOKEN', 'Invalid or expired reset link', 400);
    }

    const passwordHash = await hashPassword(newPassword);

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: reset.userId },
        data: { passwordHash },
      }),
      this.prisma.passwordResetToken.update({
        where: { id: reset.id },
        data: { usedAt: new Date() },
      }),
      // Revoke all existing sessions
      this.prisma.session.updateMany({
        where: { userId: reset.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
  }

  // ─── Private helpers ────────────────────────────────

  private async createTokenPair(
    user: { id: string; email: string; role: string; country: string },
    context: { ip?: string; userAgent?: string },
  ): Promise<TokenPair> {
    const payload: Omit<JwtPayload, 'iat' | 'exp'> = {
      sub: user.id,
      email: user.email,
      role: user.role as JwtPayload['role'],
      country: user.country as JwtPayload['country'],
    };

    const { token: accessToken, expiresAt: accessExp } = await signAccessToken(
      payload,
      jwtConfig,
    );

    const { raw: refreshToken, hash: refreshHash } = generateToken();
    const refreshExp = generateRefreshTokenExpiry(jwtConfig);

    await this.prisma.session.create({
      data: {
        userId: user.id,
        refreshTokenHash: refreshHash,
        expiresAt: refreshExp,
        ipAddress: context.ip,
        userAgent: context.userAgent,
      },
    });

    return {
      accessToken,
      refreshToken,
      accessTokenExpiresAt: accessExp,
      refreshTokenExpiresAt: refreshExp,
    };
  }

  private async recordFailedLogin(userId: string, context: { ip?: string }) {
    const user = await this.prisma.user.update({
      where: { id: userId },
      data: { failedLoginAttempts: { increment: 1 } },
    });

    if (user.failedLoginAttempts >= MAX_FAILED_ATTEMPTS) {
      await this.prisma.user.update({
        where: { id: userId },
        data: {
          lockedUntil: new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000),
          failedLoginAttempts: 0,
        },
      });
      this.logger.warn({ userId, ip: context.ip }, 'Account locked due to failed logins');
    }

    await this.auditLog(userId, 'LOGIN_FAILED', context);
  }

  private async sendVerificationEmail(userId: string, email: string, lang: 'EN' | 'ES' | 'FR') {
    const { raw, hash } = generateToken();
    const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24); // 24 hours

    await this.prisma.verificationToken.create({
      data: {
        userId,
        tokenHash: hash,
        purpose: 'EMAIL_VERIFICATION',
        expiresAt,
      },
    });

    const subject = lang === 'ES' ? 'Verifica tu correo' : 'Verify your email';
    await sendEmail({
      to: email,
      subject,
      body: `${process.env.WEB_URL ?? 'http://localhost:3000'}/auth/verify?token=${raw}`,
    });
  }

  private async auditLog(
    userId: string,
    action: string,
    context: { ip?: string; userAgent?: string },
  ) {
    await this.prisma.auditLog.create({
      data: {
        userId,
        action,
        ipAddress: context.ip,
        userAgent: context.userAgent,
      },
    });
  }
}
