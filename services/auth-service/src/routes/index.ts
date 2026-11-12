import type { ZodFastifyInstance } from '../types';
import { authRoutes } from './auth';
import { profileRoutes } from './profile';

export async function registerRoutes(app: ZodFastifyInstance) {
  await app.register(authRoutes, { prefix: '/api/v1/auth' });
  await app.register(profileRoutes, { prefix: '/api/v1/profile' });
}
