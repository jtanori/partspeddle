import { describe, expect, it } from 'vitest';
import { PrismaAuthRepository } from '../../src/services/prisma-repository';

/**
 * The Prisma binding was the one part of #23 that nothing executed: the
 * integration suite needs a database, and `prisma generate` cannot run without
 * reaching `binaries.prisma.sh`. These drive the class with a fake client, so
 * the relation-splitting, the transaction boundary and the error mapping are run
 * rather than merely compiled. They do not prove Prisma's behaviour — they prove
 * ours, given the shapes Prisma documents.
 *
 * The fake `$transaction` snapshots the state it mutates and restores it when
 * the callback throws, which is the one behaviour of Prisma's this code depends
 * on. A write placed outside the transaction therefore survives the rollback and
 * shows up here as a committed language.
 */

type FakeClient = ConstructorParameters<typeof PrismaAuthRepository>[0];

interface FakeState {
  preferredLang: string;
  profileExists: boolean;
  userExists: boolean;
}

function p2025(message = 'depends on one or more records that were not found') {
  const error = new Error(message);
  Object.assign(error, { code: 'P2025' });
  return error;
}

function transactionalClient(
  state: FakeState = { preferredLang: 'EN', profileExists: true, userExists: true },
) {
  const calls: string[] = [];

  const tx = {
    user: {
      update: async (args: { data: { preferredLang?: string } }) => {
        calls.push('user');
        if (!state.userExists) throw p2025('user row not found');
        if (args.data.preferredLang !== undefined) state.preferredLang = args.data.preferredLang;
        return {};
      },
    },
    buyerProfile: {
      update: async () => {
        calls.push('buyerProfile');
        if (!state.profileExists) throw p2025('buyer profile row not found');
        return { userId: 'user-1', firstName: 'Ana' };
      },
    },
  };

  const prisma = {
    user: tx.user,
    buyerProfile: tx.buyerProfile,
    $transaction: async <T>(fn: (t: typeof tx) => Promise<T>): Promise<T> => {
      const snapshot = { ...state };
      try {
        return await fn(tx);
      } catch (error) {
        Object.assign(state, snapshot);
        throw error;
      }
    },
  };

  return { prisma: prisma as unknown as FakeClient, state, calls };
}

describe('PrismaAuthRepository.findProfile', () => {
  it('lifts both relations out of the row and keeps the rest as the user', async () => {
    const row = {
      id: 'user-1',
      email: 'buyer@example.com',
      passwordHash: 'stored-hash',
      buyerProfile: { userId: 'user-1', firstName: 'Ana' },
      sellerProfile: null,
    };
    const prisma = { user: { findUnique: async () => row } };
    const repo = new PrismaAuthRepository(prisma as unknown as FakeClient);

    const profile = await repo.findProfile('user-1');

    expect(profile?.user).toMatchObject({ id: 'user-1', email: 'buyer@example.com' });
    // The relations must not be duplicated onto the user: the route spreads the
    // user and appends the two profiles, so a leftover key would appear twice.
    expect(profile?.user).not.toHaveProperty('buyerProfile');
    expect(profile?.user).not.toHaveProperty('sellerProfile');
    expect(profile?.buyerProfile).toEqual({ userId: 'user-1', firstName: 'Ana' });
    expect(profile?.sellerProfile).toBeNull();
  });

  it('asks for both relations in the query', async () => {
    let seen: Record<string, unknown> | undefined;
    const prisma = {
      user: {
        findUnique: async (args: Record<string, unknown>) => {
          seen = args;
          return null;
        },
      },
    };
    const repo = new PrismaAuthRepository(prisma as unknown as FakeClient);

    await expect(repo.findProfile('user-1')).resolves.toBeNull();
    expect(seen).toMatchObject({
      where: { id: 'user-1' },
      include: { buyerProfile: true, sellerProfile: true },
    });
  });
});

describe('PrismaAuthRepository.updateBuyerProfile', () => {
  it('returns the updated row and writes the language to the user, not the profile', async () => {
    const { prisma, state, calls } = transactionalClient();
    const repo = new PrismaAuthRepository(prisma);

    await expect(
      repo.updateBuyerProfile('user-1', { profile: { firstName: 'Ana' } }),
    ).resolves.toMatchObject({ firstName: 'Ana' });
    expect(state.preferredLang).toBe('EN');
    expect(calls).toEqual(['buyerProfile']);
  });

  it('writes preferredLang to the user inside the same transaction', async () => {
    const { prisma, state, calls } = transactionalClient();
    const repo = new PrismaAuthRepository(prisma);

    await repo.updateBuyerProfile('user-1', { preferredLang: 'ES', profile: { firstName: 'Ana' } });

    expect(state.preferredLang).toBe('ES');
    expect(calls).toEqual(['user', 'buyerProfile']);
  });

  it('maps P2025 from the profile write to null', async () => {
    const { prisma, state } = transactionalClient({
      preferredLang: 'EN',
      profileExists: false,
      userExists: true,
    });
    const repo = new PrismaAuthRepository(prisma);

    await expect(
      repo.updateBuyerProfile('user-1', { preferredLang: 'ES', profile: { firstName: 'Ana' } }),
    ).resolves.toBeNull();
    // The language was written first in the same transaction, so it must be gone.
    expect(state.preferredLang).toBe('EN');
  });

  it('maps P2025 from the user write to null (round 4, finding 1a)', async () => {
    const { prisma } = transactionalClient({
      preferredLang: 'EN',
      profileExists: true,
      userExists: false,
    });
    const repo = new PrismaAuthRepository(prisma);

    await expect(
      repo.updateBuyerProfile('user-1', { preferredLang: 'ES', profile: { firstName: 'Ana' } }),
    ).resolves.toBeNull();
  });

  it('leaves the user untouched when the profile write fails', async () => {
    const { prisma, state } = transactionalClient({
      preferredLang: 'EN',
      profileExists: false,
      userExists: true,
    });
    const repo = new PrismaAuthRepository(prisma);

    const result = await repo.updateBuyerProfile('user-1', {
      preferredLang: 'ES',
      profile: { firstName: 'Ana' },
    });

    expect(result).toBeNull();
    expect(state).toEqual({ preferredLang: 'EN', profileExists: false, userExists: true });
  });

  it('rethrows anything that is not P2025', async () => {
    const { prisma } = transactionalClient();
    prisma.buyerProfile.update = async () => {
      throw new Error('connection reset');
    };
    const repo = new PrismaAuthRepository(prisma);

    await expect(repo.updateBuyerProfile('user-1', { profile: {} })).rejects.toThrow(
      'connection reset',
    );
  });
});
