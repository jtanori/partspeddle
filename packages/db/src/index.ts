/**
 * Shared Prisma client.
 *
 * A single client instance is reused across hot reloads in development to
 * avoid exhausting Postgres connections, and is created lazily so importing
 * this module never opens a socket (tests can import it freely).
 */
import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis as unknown as { __ppPrisma?: PrismaClient };

export const prisma: PrismaClient =
  globalForPrisma.__ppPrisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === 'production' ? ['error'] : ['warn', 'error'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.__ppPrisma = prisma;
}

export { PrismaClient };
export type { Prisma } from '@prisma/client';
// `./hts` is also exposed as its own entrypoint so DB-free consumers (and
// tests) can import the prohibition rule without instantiating Prisma.
export * from './hts';
