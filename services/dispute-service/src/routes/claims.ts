import type { FastifyInstance } from 'fastify';
import { prisma } from '@partspeddle/db';
import { DisputeError, FROZEN_ORDER_STATUS, assertDisputable, isEscrowFrozen } from '../lib/trust';

/**
 * Dispute intake (Issue #11).
 *
 * Acceptance: opening a dispute must freeze the order *immediately* and stop
 * any automatic Stripe escrow payout.
 *
 * The previous implementation set the order to CANCELLED, which destroyed the
 * order's real state and lost any ability to later pay or refund it. The
 * freeze is now a first-class DISPUTED status, and the payout path checks for
 * active disputes independently of status.
 */
export async function disputeRoutes(fastify: FastifyInstance) {
  fastify.post('/open', async (request, reply) => {
    const { orderId, reason, evidencePhotos } = request.body as {
      orderId?: string;
      reason?: string;
      evidencePhotos?: string[];
    };

    if (!orderId || !reason || reason.trim().length < 10) {
      return reply.code(400).send({
        error: 'orderId and a reason of at least 10 characters are required',
        code: 'VALIDATION_ERROR',
      });
    }

    const order = await prisma.order.findUnique({ where: { id: orderId } });
    if (!order) {
      return reply.code(404).send({ error: 'Order not found', code: 'ORDER_NOT_FOUND' });
    }

    try {
      assertDisputable(
        {
          id: order.id,
          status: order.status,
          buyerId: order.buyerId,
          borderScannedAt: order.borderScannedAt,
          deliveredAt: order.completedAt,
        },
        (request as unknown as { user: { sub: string } }).user.sub,
      );
    } catch (error) {
      if (error instanceof DisputeError) {
        return reply.code(error.status).send({ error: error.message, code: error.code });
      }
      throw error;
    }

    // One dispute per order (the schema enforces @unique on orderId).
    const existing = await prisma.dispute.findUnique({ where: { orderId } });
    if (existing && isEscrowFrozen([existing.status])) {
      return reply.code(409).send({
        error: 'A dispute is already open for this order',
        code: 'DISPUTE_EXISTS',
        disputeId: existing.id,
      });
    }

    const [dispute] = await prisma.$transaction([
      prisma.dispute.upsert({
        where: { orderId },
        create: {
          orderId,
          reason,
          evidencePhotos: evidencePhotos ?? [],
          status: 'OPEN',
        },
        update: {
          reason,
          evidencePhotos: evidencePhotos ?? [],
          status: 'OPEN',
        },
      }),
      prisma.order.update({
        where: { id: orderId },
        data: { status: FROZEN_ORDER_STATUS },
      }),
    ]);

    return reply.code(201).send({
      disputeId: dispute.id,
      status: 'ESCROW_FROZEN',
      orderStatus: FROZEN_ORDER_STATUS,
    });
  });

  fastify.get('/:orderId', async (request, reply) => {
    const { orderId } = request.params as { orderId: string };
    const dispute = await prisma.dispute.findUnique({ where: { orderId } });
    if (!dispute) {
      return reply.code(404).send({ error: 'No dispute for this order', code: 'NOT_FOUND' });
    }
    return { ...dispute, escrowFrozen: isEscrowFrozen([dispute.status]) };
  });
}
