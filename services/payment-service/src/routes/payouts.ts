import type { FastifyInstance } from 'fastify';
import { prisma } from '@partspeddle/db';
import { stripe } from '../lib/stripe';
import {
  EscrowError,
  borderScanIdempotencyKey,
  calculateSplit,
  planBorderPayout,
  type OrderStatus,
} from '../lib/escrow';
import { authenticateScanner } from '../lib/scanner-auth';

/**
 * Escrow release — called by the parcel company's border scanner when a
 * parcel crosses at Tijuana (Issue #8).
 *
 * Funds leave escrow ONLY here. The transfer is sent to the yard's connected
 * Stripe account; Stripe performs USD -> MXN settlement to the CLABE on file.
 */
export async function payoutRoutes(fastify: FastifyInstance) {
  fastify.post('/border-scan/:orderId', async (request, reply) => {
    const { orderId } = request.params as { orderId: string };

    // Fail closed: an unset secret is a misconfiguration, not permission to pay.
    const auth = authenticateScanner(
      request.headers['x-scanner-secret'],
      process.env.BORDER_SCANNER_SECRET,
    );
    if (!auth.ok) {
      if (auth.status === 503) request.log.error(auth.error);
      return reply.code(auth.status).send({ error: auth.error, code: auth.code });
    }

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: {
        seller: { include: { sellerProfile: true } },
        // Issue #11: an active dispute freezes escrow independently of status.
        dispute: true,
      },
    });

    if (!order) {
      return reply.code(404).send({ error: 'Order not found', code: 'ORDER_NOT_FOUND' });
    }

    let plan;
    try {
      plan = planBorderPayout({
        id: order.id,
        status: order.status as OrderStatus,
        amountTotal: order.amountTotal.toString(),
        platformFee: order.platformFee.toString(),
        transferGroupId: order.transferGroupId,
        stripePaymentIntentId: order.stripePaymentIntentId,
        borderScannedAt: order.borderScannedAt,
        sellerStripeAccountId: order.seller.sellerProfile?.stripeAccountId,
        sellerClabe: order.seller.sellerProfile?.clabe,
        disputeStatuses: order.dispute ? [order.dispute.status] : [],
      });
    } catch (error) {
      if (error instanceof EscrowError) {
        return reply.code(error.status).send({ error: error.message, code: error.code });
      }
      throw error;
    }

    // Stripe-side idempotency: a retried request cannot double-pay.
    const transfer = await stripe.transfers.create(
      {
        amount: plan.amountCents,
        currency: plan.currency,
        destination: plan.destination,
        transfer_group: plan.transferGroup,
        metadata: { orderId: order.id, reason: 'border_scan' },
      },
      { idempotencyKey: borderScanIdempotencyKey(order.id) },
    );

    const feeCents = Math.round(Number(order.platformFee) * 100);

    await prisma.$transaction([
      prisma.order.update({
        where: { id: order.id },
        data: { status: plan.nextStatus, borderScannedAt: new Date() },
      }),
      prisma.transaction.create({
        data: {
          orderId: order.id,
          type: 'TRANSFER',
          amount: plan.amountCents / 100,
          currency: 'usd',
          stripeReferenceId: transfer.id,
          status: 'succeeded',
        },
      }),
    ]);

    return {
      message: 'Payout triggered and escrow released',
      orderId: order.id,
      transferId: transfer.id,
      amountCents: plan.amountCents,
      platformFeeCents: feeCents,
      status: plan.nextStatus,
    };
  });

  /** Preview the split for an order total without moving money. */
  fastify.get('/quote', async (request, reply) => {
    const { amount } = request.query as { amount?: string };
    const total = Number(amount);

    if (!Number.isFinite(total) || total <= 0) {
      return reply
        .code(400)
        .send({ error: 'amount must be a positive number', code: 'INVALID_AMOUNT' });
    }

    return calculateSplit(total);
  });
}
