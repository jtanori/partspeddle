import type { FastifyReply } from 'fastify';
import type { ZodFastifyInstance as FastifyInstance } from '../types';
import { requireAuth } from '../middleware/auth';
import { UpdateBuyerProfileSchema } from '@partspeddle/validators';
import { AuthService, AuthServiceError } from '../services/auth-service';

/**
 * Issue #23: these routes used `app.prisma` directly. Every other route takes
 * its storage from the injected `AuthRepository`, which is what lets the suite
 * run without a database — profile was reachable only through Prisma, so
 * `buildServer({ repository })` could not exercise it at all. The queries and
 * the password-hash rule moved to `AuthService`; nothing here touches the ORM.
 */
export async function profileRoutes(app: FastifyInstance) {
  const authService = new AuthService(app.repository, app.logger, app.authOptions);

  const fail = (reply: FastifyReply, err: unknown) => {
    if (err instanceof AuthServiceError) {
      return reply.status(err.status).send({ error: err.message, code: err.code });
    }
    throw err;
  };

  // Get own profile
  app.get('/me', { preValidation: requireAuth }, async (req, reply) => {
    try {
      return reply.send(await authService.getProfile(req.user!.sub));
    } catch (err) {
      return fail(reply, err);
    }
  });

  // Update buyer profile
  app.patch(
    '/buyer',
    {
      preValidation: requireAuth,
      schema: { body: UpdateBuyerProfileSchema },
    },
    async (req, reply) => {
      try {
        const body = req.body as Record<string, unknown> & { preferredLang?: 'EN' | 'ES' };
        return reply.send(await authService.updateBuyerProfile(req.user!.sub, body));
      } catch (err) {
        return fail(reply, err);
      }
    },
  );
}
