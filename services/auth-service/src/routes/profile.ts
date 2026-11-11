import type { FastifyInstance } from 'fastify';
import { requireAuth } from '../middleware/auth';
import { UpdateBuyerProfileSchema } from '@partspeddle/validators';

export async function profileRoutes(app: FastifyInstance) {
  // Get own profile
  app.get(
    '/me',
    { preHandler: requireAuth },
    async (req, reply) => {
      const userId = req.user!.sub;
      const user = await app.prisma.user.findUnique({
        where: { id: userId },
        include: {
          buyerProfile: true,
          sellerProfile: true,
        },
      });
      if (!user) {
        return reply.status(404).send({ error: 'User not found', code: 'NOT_FOUND' });
      }
      // Never expose password hash
      const { passwordHash, ...safe } = user;
      return reply.send(safe);
    },
  );

  // Update buyer profile
  app.patch(
    '/buyer',
    {
      preHandler: requireAuth,
      schema: { body: UpdateBuyerProfileSchema },
    },
    async (req, reply) => {
      const userId = req.user!.sub;
      const profile = await app.prisma.buyerProfile.update({
        where: { userId },
        data: req.body,
      });
      return reply.send(profile);
    },
  );
}
