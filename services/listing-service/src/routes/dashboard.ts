import type { FastifyInstance } from 'fastify';
import { prisma } from '@partspeddle/db';

export async function dashboardRoutes(fastify: FastifyInstance) {
  // Get Seller Inventory Stats
  fastify.get('/seller/stats', async (request, reply) => {
    const sellerId = request.userId;
    // Fail closed. `where: { sellerId: undefined }` is silently treated as "no
    // filter" by Prisma, which would return every seller's data instead of
    // erroring — so refuse the request rather than run it unscoped.
    if (!sellerId) {
      return reply.code(401).send({ error: 'Unauthorized', code: 'UNAUTHORIZED' });
    }

    const [active, sold, draft] = await Promise.all([
      prisma.listing.count({ where: { sellerId, status: 'ACTIVE' } }),
      prisma.listing.count({ where: { sellerId, status: 'SOLD' } }),
      prisma.listing.count({ where: { sellerId, status: 'DRAFT' } }),
    ]);
    return { active, sold, draft };
  });

  // Get Seller Inventory List
  fastify.get('/seller/inventory', async (request, reply) => {
    const sellerId = request.userId;
    if (!sellerId) {
      return reply.code(401).send({ error: 'Unauthorized', code: 'UNAUTHORIZED' });
    }

    const inventory = await prisma.listing.findMany({
      where: { sellerId },
      orderBy: { createdAt: 'desc' },
    });
    return inventory;
  });
}
