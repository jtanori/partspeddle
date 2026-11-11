import { FastifyInstance } from 'fastify';
import { prisma } from '@partspeddle/db';
import { stripe } from '../lib/stripe';

export async function payoutRoutes(fastify: FastifyInstance) {
  // This endpoint is called by your internal Parcel Company system
  // when the part is scanned at the border (Tijuana -> San Ysidro)
  fastify.post('/border-scan/:orderId', async (request, reply) => {
    const { orderId } = request.params as { orderId: string };

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: { seller: { include: { sellerProfile: true } } },
    });

    if (!order || order.status !== 'PAID_ESCROW') {
      return reply.code(400).send({ error: 'Order not ready for payout' });
    }

    const sellerStripeId = order.seller.sellerProfile?.stripeAccountId;
    const netPayoutCents = Math.round(
      (Number(order.amountTotal) - Number(order.platformFee)) * 100,
    );

    // 1. Trigger Transfer to Mexican Yard
    await stripe.transfers.create({
      amount: netPayoutCents,
      currency: 'usd', // Stripe handles USD -> MXN conversion to yard's CLABE
      destination: sellerStripeId!,
      transfer_group: order.transferGroupId!,
    });

    // 2. Update Order Status
    await prisma.order.update({
      where: { id: orderId },
      data: { status: 'AT_BORDER' },
    });

    return { message: 'Payout triggered and escrow released' };
  });
}
