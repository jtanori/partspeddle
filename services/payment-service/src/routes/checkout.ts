import { FastifyInstance } from 'fastify';
import { prisma } from '@partspeddle/db';
import { stripe } from '../lib/stripe';
import { calculateSplit } from '../lib/escrow';
import { checkProhibited } from '../lib/prohibited';

export async function checkoutRoutes(fastify: FastifyInstance) {
  fastify.post('/create-intent', async (request, reply) => {
    const { listingId } = request.body as { listingId: string };
    const userId = request.userId;
    if (!userId) {
      return reply.code(401).send({ error: 'Unauthorized', code: 'UNAUTHORIZED' });
    }

    // 1. Get Listing, Seller Fee, and HTS
    const listing = await prisma.listing.findUnique({
      where: { id: listingId },
      include: { seller: { include: { sellerProfile: true } } },
    });

    if (!listing) return reply.code(404).send({ error: 'Listing not found' });

    // 2. Guardrail: Prohibited HTS Check
    // Matches the heading *and* every subheading beneath it (8421.39.01).
    //
    // `isProhibited` must be passed too: a listing can be flagged at creation
    // (Issue #4) while carrying a null or unrelated htsCode, and checking only
    // the code let that listing through to payment.
    const prohibited = checkProhibited({
      htsCode: listing.htsCode,
      isProhibited: listing.isProhibited,
    });
    if (prohibited.prohibited) {
      return reply.code(prohibited.status!).send({
        error: prohibited.code,
        message: prohibited.message,
      });
    }

    const sellerProfile = listing.seller.sellerProfile;
    if (!sellerProfile?.stripeAccountId) {
      return reply.code(400).send({ error: 'Seller not set up for payments' });
    }

    const amountCents = Math.round(Number(listing.price) * 100);
    const feePercent = Number(sellerProfile.platformFeePercent || 12);
    // Single source of truth for the split, shared with the border-scan payout.
    const split = calculateSplit(amountCents / 100, feePercent);
    const platformFeeCents = split.feeCents;

    // 3. Create Stripe Payment Intent with Escrow Hold
    // We use "transfer_group" to link this charge to a future payout
    // triggered by your parcel company scan.
    const transferGroup = `order_${Date.now()}`;

    const paymentIntent = await stripe.paymentIntents.create({
      amount: amountCents,
      currency: 'usd',
      payment_method_types: ['card'],
      transfer_group: transferGroup,
      metadata: { listingId, buyerId: userId, sellerId: listing.sellerId },
    });

    // 4. Create Pending Order in DB
    const order = await prisma.order.create({
      data: {
        buyerId: userId,
        sellerId: listing.sellerId,
        listingId: listing.id,
        amountTotal: listing.price,
        platformFee: platformFeeCents / 100,
        amountTax: 0, // Calculated in real checkout
        amountShipping: 0, // Calculated by shipping-engine
        stripePaymentIntentId: paymentIntent.id,
        transferGroupId: transferGroup,
        status: 'PENDING_PAYMENT',
        htsCode: listing.htsCode,
      },
    });

    return { clientSecret: paymentIntent.client_secret, orderId: order.id };
  });
}
