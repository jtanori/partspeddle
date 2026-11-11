import type { FastifyInstance } from 'fastify';
import {
  RegisterBuyerSchema,
  RegisterSellerSchema,
  LoginSchema,
  RefreshTokenSchema,
  EmailVerificationSchema,
  RequestPasswordResetSchema,
  ResetPasswordSchema,
} from '@partspeddle/validators';
import { AuthService, AuthServiceError } from '../services/auth-service';
import { z } from 'zod';

export async function authRoutes(app: FastifyInstance) {
  const authService = new AuthService(app.prisma, app.logger);

  // Stricter rate limit for auth endpoints
  const strictLimit = {
    rateLimit: {
      max: 10,
      timeWindow: '1 minute',
    },
  };

  const context = (req: any) => ({
    ip: req.ip,
    userAgent: req.headers['user-agent'],
  });

  app.post(
    '/register/buyer',
    { schema: { body: RegisterBuyerSchema }, config: strictLimit },
    async (req, reply) => {
      try {
        const result = await authService.registerBuyer(req.body, context(req));
        return reply.status(201).send(result);
      } catch (err) {
        if (err instanceof AuthServiceError) {
          return reply.status(err.status).send({ error: err.message, code: err.code });
        }
        throw err;
      }
    },
  );

  app.post(
    '/register/seller',
    { schema: { body: RegisterSellerSchema }, config: strictLimit },
    async (req, reply) => {
      try {
        const result = await authService.registerSeller(req.body, context(req));
        return reply.status(201).send(result);
      } catch (err) {
        if (err instanceof AuthServiceError) {
          return reply.status(err.status).send({ error: err.message, code: err.code });
        }
        throw err;
      }
    },
  );

  app.post(
    '/login',
    { schema: { body: LoginSchema }, config: strictLimit },
    async (req, reply) => {
      try {
        const tokens = await authService.login(req.body, context(req));
        return reply.send(tokens);
      } catch (err) {
        if (err instanceof AuthServiceError) {
          return reply.status(err.status).send({ error: err.message, code: err.code });
        }
        throw err;
      }
    },
  );

  app.post(
    '/refresh',
    { schema: { body: RefreshTokenSchema } },
    async (req, reply) => {
      try {
        const tokens = await authService.refresh(req.body.refreshToken, context(req));
        return reply.send(tokens);
      } catch (err) {
        if (err instanceof AuthServiceError) {
          return reply.status(err.status).send({ error: err.message, code: err.code });
        }
        throw err;
      }
    },
  );

  app.post(
    '/logout',
    { schema: { body: RefreshTokenSchema } },
    async (req, reply) => {
      await authService.logout(req.body.refreshToken);
      return reply.status(204).send();
    },
  );

  app.post(
    '/verify-email',
    { schema: { body: EmailVerificationSchema } },
    async (req, reply) => {
      try {
        const result = await authService.verifyEmail(req.body.token);
        return reply.send(result);
      } catch (err) {
        if (err instanceof AuthServiceError) {
          return reply.status(err.status).send({ error: err.message, code: err.code });
        }
        throw err;
      }
    },
  );

  app.post(
    '/password-reset/request',
    { schema: { body: RequestPasswordResetSchema }, config: strictLimit },
    async (req, reply) => {
      await authService.requestPasswordReset(req.body.email);
      // Always return 204 to prevent enumeration
      return reply.status(204).send();
    },
  );

  app.post(
    '/password-reset/confirm',
    { schema: { body: ResetPasswordSchema } },
    async (req, reply) => {
      try {
        await authService.resetPassword(req.body.token, req.body.newPassword);
        return reply.status(204).send();
      } catch (err) {
        if (err instanceof AuthServiceError) {
          return reply.status(err.status).send({ error: err.message, code: err.code });
        }
        throw err;
      }
    },
  );
}
