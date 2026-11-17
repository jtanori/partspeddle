import { describe, expect, it } from 'vitest';
import { PrismaAuthRepository } from '../../src/services/prisma-repository';

/**
 * The Prisma binding was the one part of #23 that nothing executed: the
 * integration suite needs a database, and `prisma generate` cannot run without
 * reaching `binaries.prisma.sh`. These drive the class with a fake client, so
 * the relation-splitting and the error mapping are run rather than merely
 * compiled. They do not prove Prisma's behaviour — they prove ours, given the
 * shapes Prisma documents.
 */

type FakeClient = ConstructorParameters<typeof PrismaAuthRepository>[0];

function repoWithUpdate(update: () => Promise<unknown>) {
  const prisma = {
    user: { update: async () => ({}) },
    buyerProfile: { update },
  };
  return new PrismaAuthRepository(prisma as unknown as FakeClient);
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
  it('returns the updated row', async () => {
    const repo = repoWithUpdate(async () => ({ userId: 'user-1', firstName: 'Ana' }));

    await expect(
      repo.updateBuyerProfile('user-1', { profile: { firstName: 'Ana' } }),
    ).resolves.toMatchObject({ firstName: 'Ana' });
  });

  it('writes preferredLang to the user before touching the profile', async () => {
    const order: string[] = [];
    const prisma = {
      user: {
        update: async () => {
          order.push('user');
          return {};
        },
      },
      buyerProfile: {
        update: async () => {
          order.push('buyerProfile');
          return { userId: 'user-1' };
        },
      },
    };
    const repo = new PrismaAuthRepository(prisma as unknown as FakeClient);

    await repo.updateBuyerProfile('user-1', {
      preferredLang: 'ES',
      profile: { firstName: 'Ana' },
    });

    expect(order).toEqual(['user', 'buyerProfile']);
  });

  it('maps P2025 to null, so the caller can answer 404 instead of 500', async () => {
    const repo = repoWithUpdate(async () => {
      const error = new Error('An operation failed because it depends on one or more records.');
      Object.assign(error, { code: 'P2025' });
      throw error;
    });

    await expect(
      repo.updateBuyerProfile('user-1', { profile: { firstName: 'Ana' } }),
    ).resolves.toBeNull();
  });

  it('rethrows anything that is not P2025', async () => {
    const repo = repoWithUpdate(async () => {
      throw new Error('connection reset');
    });

    await expect(repo.updateBuyerProfile('user-1', { profile: {} })).rejects.toThrow(
      'connection reset',
    );
  });
});
