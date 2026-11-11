import type { FastifyInstance } from 'fastify';

export async function sellerRoutes(app: FastifyInstance) {
  // Public: Get seller profile (for display on listings, etc.)
  app.get('/:id', async (req: any, reply) => {
    const seller = await app.prisma.sellerProfile.findUnique({
      where: { id: req.params.id },
      select: {
        id: true,
        businessName: true,
        yardCity: true,
        yardState: true,
        yardCountry: true,
        verificationStatus: true,
        averageRating: true,
        totalReviews: true,
        totalSales: true,
        yearsInBusiness: true,
        specialtyMakes: true,
        businessDescription: true,
        logoUrl: true,
      },
    });
    if (!seller) {
      return reply.status(404).send({ error: 'Seller not found' });
    }
    return seller;
  });
}
