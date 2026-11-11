import { FastifyInstance } from 'fastify';
import { prisma } from '@partspeddle/db';

export async function dashboardRoutes(fastify: FastifyInstance) {
  
  // Get Seller Inventory Stats
  fastify.get('/seller/stats', async (request, reply) => {
    const sellerId = (request as any).user.id;
    const [active, sold, draft] = await Promise.all([
      prisma.listing.count({ where: { sellerId, status: 'ACTIVE' } }),
      prisma.listing.count({ where: { sellerId, status: 'SOLD' } }),
      prisma.listing.count({ where: { sellerId, status: 'DRAFT' } }),
    ]);
    return { active, sold, draft };
  });

  // Get Seller Inventory List
  fastify.get('/seller/inventory', async (request, reply) => {
    const sellerId = (request as any).user.id;
    const inventory = await prisma.listing.findMany({
      where: { sellerId },
      orderBy: { createdAt: 'desc' }
    });
    return inventory;
  });
}
