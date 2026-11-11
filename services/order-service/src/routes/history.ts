import { FastifyInstance } from 'fastify';
import { prisma } from '@partspeddle/db';

export async function orderHistoryRoutes(fastify: FastifyInstance) {
  
  fastify.get('/buyer/orders', async (request, reply) => {
    const buyerId = (request as any).user.id;
    return prisma.order.findMany({
      where: { buyerId },
      include: { listing: true },
      orderBy: { createdAt: 'desc' }
    });
  });

  fastify.get('/seller/orders', async (request, reply) => {
    const sellerId = (request as any).user.id;
    return prisma.order.findMany({
      where: { sellerId },
      include: { listing: true },
      orderBy: { createdAt: 'desc' }
    });
  });
}
