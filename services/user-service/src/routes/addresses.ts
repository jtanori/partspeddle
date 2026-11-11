import type { FastifyInstance } from 'fastify';
import { AddressSchema } from '@partspeddle/validators';
import { z } from 'zod';

// TODO: Replace with real auth middleware (will be shared package)
const requireAuth = async (req: any, reply: any) => {
  if (!req.headers['x-user-id']) {
    return reply.status(401).send({ error: 'Unauthorized' });
  }
  req.userId = req.headers['x-user-id'];
};

export async function addressRoutes(app: FastifyInstance) {
  app.get('/', { preHandler: requireAuth }, async (req: any) => {
    const profile = await app.prisma.buyerProfile.findUnique({
      where: { userId: req.userId },
      include: { addresses: true },
    });
    return profile?.addresses ?? [];
  });

  app.post(
    '/',
    { preHandler: requireAuth, schema: { body: AddressSchema } },
    async (req: any, reply) => {
      const profile = await app.prisma.buyerProfile.findUnique({
        where: { userId: req.userId },
      });
      if (!profile) {
        return reply.status(404).send({ error: 'Buyer profile not found' });
      }

      const address = await app.prisma.address.create({
        data: { ...req.body, buyerProfileId: profile.id },
      });
      return reply.status(201).send(address);
    },
  );
}
