/**
 * Prisma-backed implementation of `AuthRepository`.
 *
 * This is the only place the auth service touches the ORM directly; all
 * security rules live in `AuthService` against the interface.
 */
import type { PrismaClient } from '@prisma/client';
import type {
  AuthRepository,
  BuyerProfileRecord,
  BuyerProfileUpdate,
  NewUser,
  ProfileRecord,
  SellerProfileRecord,
  SessionRecord,
  UserRecord,
  VerificationTokenRecord,
  PasswordResetTokenRecord,
} from './repository';

export class PrismaAuthRepository implements AuthRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    return (await this.prisma.user.findUnique({
      where: { email: email.toLowerCase() },
    })) as unknown as UserRecord | null;
  }

  async findUserById(id: string): Promise<UserRecord | null> {
    return (await this.prisma.user.findUnique({ where: { id } })) as unknown as UserRecord | null;
  }

  async createUser(input: NewUser): Promise<UserRecord> {
    return (await this.prisma.user.create({
      data: {
        email: input.email,
        passwordHash: input.passwordHash,
        role: input.role,
        country: input.country,
        preferredLang: input.preferredLang,
        ...(input.buyerProfile && {
          buyerProfile: {
            create: {
              firstName: input.buyerProfile.firstName,
              lastName: input.buyerProfile.lastName,
            },
          },
        }),
        ...(input.sellerProfile && {
          sellerProfile: {
            create: {
              businessName: input.sellerProfile.businessName,
              businessTaxId: input.sellerProfile.businessTaxId ?? null,
              businessPhone: input.sellerProfile.businessPhone,
              yardAddressLine1: input.sellerProfile.yardAddressLine1,
              yardAddressLine2: input.sellerProfile.yardAddressLine2 ?? null,
              yardCity: input.sellerProfile.yardCity,
              yardState: input.sellerProfile.yardState,
              yardPostalCode: input.sellerProfile.yardPostalCode,
              yardCountry: input.sellerProfile.yardCountry,
              verificationStatus: input.sellerProfile.verificationStatus,
            },
          },
        }),
      },
    })) as unknown as UserRecord;
  }

  async updateUser(id: string, patch: Partial<UserRecord>): Promise<UserRecord> {
    return (await this.prisma.user.update({
      where: { id },
      data: patch as never,
    })) as unknown as UserRecord;
  }

  async createSession(session: Omit<SessionRecord, 'id' | 'revokedAt'>): Promise<SessionRecord> {
    return (await this.prisma.session.create({
      data: {
        userId: session.userId,
        refreshTokenHash: session.refreshTokenHash,
        expiresAt: session.expiresAt,
        ipAddress: session.ipAddress ?? null,
        userAgent: session.userAgent ?? null,
      },
    })) as unknown as SessionRecord;
  }

  async findSessionByTokenHash(hash: string): Promise<SessionRecord | null> {
    return (await this.prisma.session.findUnique({
      where: { refreshTokenHash: hash },
    })) as unknown as SessionRecord | null;
  }

  async revokeSession(id: string): Promise<void> {
    await this.prisma.session.update({ where: { id }, data: { revokedAt: new Date() } });
  }

  async revokeSessionByTokenHash(hash: string): Promise<void> {
    await this.prisma.session.updateMany({
      where: { refreshTokenHash: hash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async revokeAllSessionsForUser(userId: string): Promise<void> {
    await this.prisma.session.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async createVerificationToken(
    token: Omit<VerificationTokenRecord, 'id' | 'usedAt'>,
  ): Promise<VerificationTokenRecord> {
    return (await this.prisma.verificationToken.create({
      data: {
        userId: token.userId,
        tokenHash: token.tokenHash,
        purpose: token.purpose,
        expiresAt: token.expiresAt,
      },
    })) as unknown as VerificationTokenRecord;
  }

  async findVerificationTokenByHash(hash: string): Promise<VerificationTokenRecord | null> {
    return (await this.prisma.verificationToken.findUnique({
      where: { tokenHash: hash },
    })) as unknown as VerificationTokenRecord | null;
  }

  async markVerificationTokenUsed(id: string): Promise<void> {
    await this.prisma.verificationToken.update({
      where: { id },
      data: { usedAt: new Date() },
    });
  }

  async createPasswordResetToken(
    token: Omit<PasswordResetTokenRecord, 'id' | 'usedAt'>,
  ): Promise<PasswordResetTokenRecord> {
    return (await this.prisma.passwordResetToken.create({
      data: {
        userId: token.userId,
        tokenHash: token.tokenHash,
        expiresAt: token.expiresAt,
      },
    })) as unknown as PasswordResetTokenRecord;
  }

  async findPasswordResetTokenByHash(hash: string): Promise<PasswordResetTokenRecord | null> {
    return (await this.prisma.passwordResetToken.findUnique({
      where: { tokenHash: hash },
    })) as unknown as PasswordResetTokenRecord | null;
  }

  async markPasswordResetTokenUsed(id: string): Promise<void> {
    await this.prisma.passwordResetToken.update({
      where: { id },
      data: { usedAt: new Date() },
    });
  }

  async recordLoginAttempt(attempt: {
    emailHash: string;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<void> {
    await this.prisma.loginAttempt.create({
      data: {
        emailHash: attempt.emailHash,
        ipAddress: attempt.ipAddress ?? null,
        userAgent: attempt.userAgent ?? null,
      },
    });
  }

  async writeAuditLog(entry: {
    userId: string | null;
    action: string;
    ipAddress?: string | null;
    userAgent?: string | null;
  }): Promise<void> {
    await this.prisma.auditLog.create({
      data: {
        userId: entry.userId,
        action: entry.action,
        ipAddress: entry.ipAddress ?? null,
        userAgent: entry.userAgent ?? null,
      },
    });
  }

  async findProfile(id: string): Promise<ProfileRecord | null> {
    const row = await this.prisma.user.findUnique({
      where: { id },
      include: { buyerProfile: true, sellerProfile: true },
    });
    if (!row) return null;

    const { buyerProfile, sellerProfile, ...user } = row as unknown as UserRecord & {
      buyerProfile: BuyerProfileRecord | null;
      sellerProfile: SellerProfileRecord | null;
    };
    return { user, buyerProfile: buyerProfile ?? null, sellerProfile: sellerProfile ?? null };
  }

  async updateBuyerProfile(
    id: string,
    input: BuyerProfileUpdate,
  ): Promise<BuyerProfileRecord | null> {
    // `preferredLang` is a `User` column: passing it to `buyerProfile.update`
    // makes Prisma reject the whole update with "Unknown argument".
    //
    // Both writes share one transaction. Sequentially, a user row that outlives
    // a deleted profile row committed the language and then failed on the
    // profile — the half-write in review round 3. P2025 from either statement
    // means a row is gone, which the caller answers as 404, and nothing is kept.
    // `$transaction`'s callback parameter is typed by the generated client,
    // which cannot be produced without `binaries.prisma.sh`. Naming the shape
    // the two statements use keeps this checked here instead of silently `any`.
    type BuyerProfileTransaction = {
      user: {
        update(args: {
          where: { id: string };
          data: { preferredLang: NonNullable<BuyerProfileUpdate['preferredLang']> };
        }): Promise<unknown>;
      };
      buyerProfile: {
        update(args: {
          where: { userId: string };
          data: BuyerProfileUpdate['profile'];
        }): Promise<unknown>;
      };
    };
    // Called as a method on the client, never through a local alias:
    // `$transaction` reads `this._engineConfig`, so extracting it first detaches
    // it and every call throws `Cannot read properties of undefined`. Only the
    // callback parameter is cast — the generated client type is not available
    // without `prisma generate`, which is why this shape was hand-written in the
    // first place, and the cast is what let the detached call look correct.
    try {
      return (await this.prisma.$transaction(async (transaction) => {
        const tx = transaction as unknown as BuyerProfileTransaction;
        if (input.preferredLang !== undefined) {
          await tx.user.update({
            where: { id },
            data: { preferredLang: input.preferredLang },
          });
        }
        return (await tx.buyerProfile.update({
          where: { userId: id },
          data: input.profile,
        })) as unknown as BuyerProfileRecord;
      })) as BuyerProfileRecord;
    } catch (error) {
      // P2025: "An operation failed because it depends on one or more records
      // that were not found." The row was deleted after the service checked for
      // it, so this is a 404 rather than the 500 an unmapped error would give.
      if ((error as { code?: string }).code === 'P2025') return null;
      throw error;
    }
  }
}
