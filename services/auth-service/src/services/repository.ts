/**
 * Storage abstraction for the auth service.
 *
 * The service depends on this interface rather than `PrismaClient` directly so
 * that every security rule (Argon2id hashing, SHA-256 token storage, lockout
 * counting) is testable without a live database. `PrismaAuthRepository` is the
 * production binding; `createInMemoryRepository` is the test double.
 */

export interface UserRecord {
  id: string;
  email: string;
  passwordHash: string;
  role: 'BUYER' | 'SELLER' | 'ADMIN';
  country: 'US' | 'CA' | 'MX';
  preferredLang: 'EN' | 'ES' | 'FR';
  emailVerified: boolean;
  emailVerifiedAt: Date | null;
  failedLoginAttempts: number;
  lockedUntil: Date | null;
  lastLoginAt: Date | null;
  lastLoginIp: string | null;
  deletedAt: Date | null;
  createdAt: Date;
}

export interface BuyerProfileRecord {
  userId: string;
  firstName: string;
  lastName: string;
}

export interface SellerProfileRecord {
  userId: string;
  businessName: string;
  businessTaxId?: string | null;
  businessPhone: string;
  yardAddressLine1: string;
  yardAddressLine2?: string | null;
  yardCity: string;
  yardState: string;
  yardPostalCode: string;
  yardCountry: 'US' | 'CA' | 'MX';
  verificationStatus: 'PENDING' | 'DOCUMENTS_SUBMITTED' | 'VERIFIED' | 'REJECTED' | 'SUSPENDED';
}

export interface SessionRecord {
  id: string;
  userId: string;
  /** SHA-256 hex digest of the raw refresh token. Never the token itself. */
  refreshTokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface VerificationTokenRecord {
  id: string;
  userId: string;
  /** SHA-256 hex digest of the raw token. */
  tokenHash: string;
  purpose: 'EMAIL_VERIFICATION' | 'EMAIL_CHANGE';
  expiresAt: Date;
  usedAt: Date | null;
}

export interface PasswordResetTokenRecord {
  id: string;
  userId: string;
  /** SHA-256 hex digest of the raw token. */
  tokenHash: string;
  expiresAt: Date;
  usedAt: Date | null;
}

export interface LoginAttemptRecord {
  id: string;
  emailHash: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  createdAt: Date;
}

export interface AuditLogRecord {
  id: string;
  userId: string | null;
  action: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  createdAt: Date;
}

/**
 * A user with both profile rows attached (Issue #23).
 *
 * The routes used to ask Prisma for this shape and forward the row. Nothing is
 * dropped on the way: `AuthService.getProfile` spreads `profile.user`, so every
 * column the query returned still reaches the response body, including ones this
 * interface does not name.
 */
export interface ProfileRecord {
  user: UserRecord;
  buyerProfile: BuyerProfileRecord | null;
  sellerProfile: SellerProfileRecord | null;
}

export interface BuyerProfileUpdate {
  /** A `User` column, not a buyer-profile one. */
  preferredLang?: UserRecord['preferredLang'];
  profile: Record<string, unknown>;
}

export interface NewUser {
  email: string;
  passwordHash: string;
  role: 'BUYER' | 'SELLER' | 'ADMIN';
  country: 'US' | 'CA' | 'MX';
  preferredLang: 'EN' | 'ES' | 'FR';
  buyerProfile?: BuyerProfileRecord;
  sellerProfile?: SellerProfileRecord;
}

export interface AuthRepository {
  findUserByEmail(email: string): Promise<UserRecord | null>;
  findUserById(id: string): Promise<UserRecord | null>;
  createUser(input: NewUser): Promise<UserRecord>;
  updateUser(id: string, patch: Partial<UserRecord>): Promise<UserRecord>;

  createSession(session: Omit<SessionRecord, 'id' | 'revokedAt'>): Promise<SessionRecord>;
  findSessionByTokenHash(hash: string): Promise<SessionRecord | null>;
  revokeSession(id: string): Promise<void>;
  revokeSessionByTokenHash(hash: string): Promise<void>;
  revokeAllSessionsForUser(userId: string): Promise<void>;

  createVerificationToken(
    token: Omit<VerificationTokenRecord, 'id' | 'usedAt'>,
  ): Promise<VerificationTokenRecord>;
  findVerificationTokenByHash(hash: string): Promise<VerificationTokenRecord | null>;
  markVerificationTokenUsed(id: string): Promise<void>;

  createPasswordResetToken(
    token: Omit<PasswordResetTokenRecord, 'id' | 'usedAt'>,
  ): Promise<PasswordResetTokenRecord>;
  findPasswordResetTokenByHash(hash: string): Promise<PasswordResetTokenRecord | null>;
  markPasswordResetTokenUsed(id: string): Promise<void>;

  writeAuditLog(entry: Omit<AuditLogRecord, 'id' | 'createdAt'>): Promise<void>;

  /**
   * Records a rejected login for an address that has no user row (Issue #20).
   * The known-user path writes twice (updateUser + audit); this is what lets the
   * unknown-user path cost the same.
   */
  recordLoginAttempt(attempt: Omit<LoginAttemptRecord, 'id' | 'createdAt'>): Promise<void>;

  /** Issue #23: `/me` reads the user and both profile rows as one shape. */
  findProfile(userId: string): Promise<ProfileRecord | null>;

  /**
   * Issue #23: `/buyer`. The split matters — `preferredLang` belongs to the
   * user, and the rest belongs to the buyer profile.
   */
  updateBuyerProfile(userId: string, input: BuyerProfileUpdate): Promise<BuyerProfileRecord | null>;
}

export interface OutboxEmail {
  to: string;
  subject: string;
  body: string;
}

export interface InMemoryRepository extends AuthRepository {
  /** Test-only escape hatch. Never used by production code. */
  _raw: {
    users: Map<string, UserRecord>;
    buyerProfiles: Map<string, BuyerProfileRecord>;
    sellerProfiles: Map<string, SellerProfileRecord>;
    sessions: Map<string, SessionRecord>;
    verificationTokens: Map<string, VerificationTokenRecord>;
    passwordResetTokens: Map<string, PasswordResetTokenRecord>;
    auditLogs: AuditLogRecord[];
    loginAttempts: LoginAttemptRecord[];
    emails: OutboxEmail[];
  };
}

let counter = 0;
const nextId = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`;

export function createInMemoryRepository(): InMemoryRepository {
  const users = new Map<string, UserRecord>();
  const buyerProfiles = new Map<string, BuyerProfileRecord>();
  const sellerProfiles = new Map<string, SellerProfileRecord>();
  const sessions = new Map<string, SessionRecord>();
  const verificationTokens = new Map<string, VerificationTokenRecord>();
  const passwordResetTokens = new Map<string, PasswordResetTokenRecord>();
  const auditLogs: AuditLogRecord[] = [];
  const loginAttempts: LoginAttemptRecord[] = [];
  const emails: OutboxEmail[] = [];

  return {
    _raw: {
      users,
      buyerProfiles,
      sellerProfiles,
      sessions,
      verificationTokens,
      passwordResetTokens,
      auditLogs,
      loginAttempts,
      emails,
    },

    async findUserByEmail(email) {
      return users.get(email.toLowerCase()) ?? null;
    },

    async findUserById(id) {
      return [...users.values()].find((u) => u.id === id) ?? null;
    },

    async createUser(input) {
      const user: UserRecord = {
        id: nextId(),
        email: input.email.toLowerCase(),
        passwordHash: input.passwordHash,
        role: input.role,
        country: input.country,
        preferredLang: input.preferredLang,
        emailVerified: false,
        emailVerifiedAt: null,
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: null,
        lastLoginIp: null,
        deletedAt: null,
        createdAt: new Date(),
      };
      users.set(user.email, user);
      if (input.buyerProfile) {
        buyerProfiles.set(user.id, { ...input.buyerProfile, userId: user.id });
      }
      if (input.sellerProfile) {
        sellerProfiles.set(user.id, { ...input.sellerProfile, userId: user.id });
      }
      return user;
    },

    async updateUser(id, patch) {
      const user = [...users.values()].find((u) => u.id === id);
      if (!user) throw new Error(`User ${id} not found`);
      Object.assign(user, patch);
      return user;
    },

    async createSession(input) {
      const session: SessionRecord = { ...input, id: nextId(), revokedAt: null };
      sessions.set(session.id, session);
      return session;
    },

    async findSessionByTokenHash(hash) {
      return [...sessions.values()].find((s) => s.refreshTokenHash === hash) ?? null;
    },

    async revokeSession(id) {
      const session = sessions.get(id);
      if (session) session.revokedAt = new Date();
    },

    async revokeSessionByTokenHash(hash) {
      for (const session of sessions.values()) {
        if (session.refreshTokenHash === hash && session.revokedAt === null) {
          session.revokedAt = new Date();
        }
      }
    },

    async revokeAllSessionsForUser(userId) {
      for (const session of sessions.values()) {
        if (session.userId === userId && session.revokedAt === null) {
          session.revokedAt = new Date();
        }
      }
    },

    async createVerificationToken(input) {
      const token: VerificationTokenRecord = { ...input, id: nextId(), usedAt: null };
      verificationTokens.set(token.id, token);
      return token;
    },

    async findVerificationTokenByHash(hash) {
      return [...verificationTokens.values()].find((t) => t.tokenHash === hash) ?? null;
    },

    async markVerificationTokenUsed(id) {
      const token = verificationTokens.get(id);
      if (token) token.usedAt = new Date();
    },

    async createPasswordResetToken(input) {
      const token: PasswordResetTokenRecord = { ...input, id: nextId(), usedAt: null };
      passwordResetTokens.set(token.id, token);
      return token;
    },

    async findPasswordResetTokenByHash(hash) {
      return [...passwordResetTokens.values()].find((t) => t.tokenHash === hash) ?? null;
    },

    async markPasswordResetTokenUsed(id) {
      const token = passwordResetTokens.get(id);
      if (token) token.usedAt = new Date();
    },

    async writeAuditLog(entry) {
      auditLogs.push({ ...entry, id: nextId(), createdAt: new Date() });
    },

    async recordLoginAttempt(attempt) {
      loginAttempts.push({ ...attempt, id: nextId(), createdAt: new Date() });
    },

    async findProfile(id) {
      const user = [...users.values()].find((u) => u.id === id);
      if (!user) return null;
      return {
        user,
        buyerProfile: buyerProfiles.get(id) ?? null,
        sellerProfile: sellerProfiles.get(id) ?? null,
      };
    },

    async updateBuyerProfile(id, input) {
      const user = [...users.values()].find((u) => u.id === id);
      const profile = buyerProfiles.get(id);
      // Both rows are resolved before either is written: the Prisma binding does
      // the two updates in one transaction, and a double that committed the
      // language first would hide exactly that half-write (#23 review round 4).
      if (!user || !profile) return null;
      if (input.preferredLang !== undefined) user.preferredLang = input.preferredLang;
      Object.assign(profile, input.profile);
      return profile;
    },
  };
}
