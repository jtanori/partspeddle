import type { FastifyInstance } from 'fastify';
import { prisma } from '@partspeddle/db';

export async function orderHistoryRoutes(fastify: FastifyInstance) {
  fastify.get('/buyer/orders', async (request, reply) => {
    const buyerId = request.userId;
    // Fail closed: an undefined id would drop the WHERE clause entirely and
    // return every buyer's orders.
    if (!buyerId) {
      return reply.code(401).send({ error: 'Unauthorized', code: 'UNAUTHORIZED' });
    }

    return prisma.order.findMany({
      where: { buyerId },
      include: { listing: true },
      orderBy: { createdAt: 'desc' },
    });
  });

  fastify.get('/seller/orders', async (request, reply) => {
    const sellerId = request.userId;
    if (!sellerId) {
      return reply.code(401).send({ error: 'Unauthorized', code: 'UNAUTHORIZED' });
    }

    return prisma.order.findMany({
      where: { sellerId },
      include: { listing: true },
      orderBy: { createdAt: 'desc' },
    });
  });
}
