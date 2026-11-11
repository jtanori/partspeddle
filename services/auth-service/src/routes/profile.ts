import type { ZodFastifyInstance as FastifyInstance } from '../types';
import { requireAuth } from '../middleware/auth';
import { UpdateBuyerProfileSchema } from '@partspeddle/validators';

export async function profileRoutes(app: FastifyInstance) {
  // Get own profile
  app.get('/me', { preValidation: requireAuth }, async (req, reply) => {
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
    // Never expose the password hash to the client: build the response
    // explicitly rather than spreading the ORM row.
    const safe = { ...user } as Record<string, unknown>;
    delete safe.passwordHash;
    return reply.send(safe);
  });

  // Update buyer profile
  app.patch(
    '/buyer',
    {
      preValidation: requireAuth,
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
