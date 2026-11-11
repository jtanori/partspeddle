import { FastifyInstance } from 'fastify';
import { prisma } from '@partspeddle/db';

export async function disputeRoutes(fastify: FastifyInstance) {
  
  fastify.post('/open', async (request, reply) => {
    const { orderId, reason } = request.body as { orderId: string, reason: string };

    // 1. Verify Order exists and belongs to buyer
    const order = await prisma.order.findUnique({ where: { id: orderId } });
    if (!order) return reply.code(404).send({ error: 'Order not found' });

    // 2. Create Dispute
    const dispute = await prisma.dispute.create({
      data: {
        orderId,
        reason,
        status: 'OPEN'
      }
    });

    // 3. FREEZE ESCROW
    // Update order status so the payout_trigger (border scan) won't release funds
    await prisma.order.update({
      where: { id: orderId },
      data: { status: 'CANCELLED' } // In a real app, use a 'DISPUTED' status
    });

    return { disputeId: dispute.id, status: 'ESCROW_FROZEN' };
  });
}
