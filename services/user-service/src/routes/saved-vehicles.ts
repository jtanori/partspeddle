import type { FastifyInstance } from 'fastify';
import { SavedVehicleSchema } from '@partspeddle/validators';

const requireAuth = async (req: any, reply: any) => {
  if (!req.headers['x-user-id']) {
    return reply.status(401).send({ error: 'Unauthorized' });
  }
  req.userId = req.headers['x-user-id'];
};

export async function savedVehicleRoutes(app: FastifyInstance) {
  app.get('/', { preHandler: requireAuth }, async (req: any) => {
    const profile = await app.prisma.buyerProfile.findUnique({
      where: { userId: req.userId },
      include: { savedVehicles: true },
    });
    return profile?.savedVehicles ?? [];
  });

  app.post(
    '/',
    { preHandler: requireAuth, schema: { body: SavedVehicleSchema } },
    async (req: any, reply) => {
      const profile = await app.prisma.buyerProfile.findUnique({
        where: { userId: req.userId },
      });
      if (!profile) {
        return reply.status(404).send({ error: 'Buyer profile not found' });
      }

      const vehicle = await app.prisma.savedVehicle.create({
        data: { ...req.body, buyerProfileId: profile.id },
      });
      return reply.status(201).send(vehicle);
    },
  );
}
