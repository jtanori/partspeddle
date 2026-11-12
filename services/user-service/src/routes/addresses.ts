import type { FastifyInstance } from 'fastify';
import { requireAuth } from '../middleware/auth';
import { AddressSchema } from '@partspeddle/validators';

export async function addressRoutes(app: FastifyInstance) {
  app.get('/', { preValidation: requireAuth }, async (req: any) => {
    const profile = await app.prisma.buyerProfile.findUnique({
      where: { userId: req.userId },
      include: { addresses: true },
    });
    return profile?.addresses ?? [];
  });

  app.post(
    '/',
    { preValidation: requireAuth, schema: { body: AddressSchema } },
    async (req: any, reply) => {
      const profile = await app.prisma.buyerProfile.findUnique({
        where: { userId: req.userId },
      });
      if (!profile) {
        return reply.status(404).send({ error: 'Buyer profile not found' });
      }

      const address = await app.prisma.address.create({
        // `userId` is NOT NULL on this model and is not part of the
        // request body, so it has to come from the token.
        data: { ...req.body, buyerProfileId: profile.id, userId: req.userId },
      });
      return reply.status(201).send(address);
    },
  );
}
