import { FastifyInstance } from 'fastify';
import { prisma } from '@partspeddle/db';
import { stripe, PROHIBITED_HTS, calculateFees } from '../lib/stripe';

export async function checkoutRoutes(fastify: FastifyInstance) {
  
  fastify.post('/create-intent', async (request, reply) => {
    const { listingId } = request.body as { listingId: string };
    const userId = (request as any).user.id;

    // 1. Get Listing, Seller Fee, and HTS
    const listing = await prisma.listing.findUnique({
      where: { id: listingId },
      include: { seller: { include: { sellerProfile: true } } }
    });

    if (!listing) return reply.code(404).send({ error: 'Listing not found' });
    
    // 2. Guardrail: Prohibited HTS Check
    if (listing.htsCode && PROHIBITED_HTS.includes(listing.htsCode)) {
      return reply.code(403).send({ 
        error: 'PROHIBITED_ITEM', 
        message: 'Used catalytic converters and airbags cannot be shipped cross-border.' 
      });
    }

    const sellerProfile = listing.seller.sellerProfile;
    if (!sellerProfile?.stripeAccountId) {
      return reply.code(400).send({ error: 'Seller not set up for payments' });
    }

    const amountCents = Math.round(Number(listing.price) * 100);
    const feePercent = Number(sellerProfile.platformFeePercent || 12);
    const platformFeeCents = calculateFees(amountCents, feePercent);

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
        platformFee: (platformFeeCents / 100),
        amountTax: 0, // Calculated in real checkout
        amountShipping: 0, // Calculated by shipping-engine
        stripePaymentIntentId: paymentIntent.id,
        transferGroupId: transferGroup,
        status: 'PENDING_PAYMENT',
        htsCode: listing.htsCode
      }
    });

    return { clientSecret: paymentIntent.client_secret, orderId: order.id };
  });
}
