import { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '@partspeddle/db';

export async function listingRoutes(fastify: FastifyInstance) {
  fastify.post('/', async (request, reply) => {
    // Basic listing creation logic
    const bodySchema = z.object({
      title: z.string().min(10),
      price: z.number().positive(),
      vehicleId: z.string().uuid(),
      partCategoryId: z.string().uuid(),
    });
    
    const data = bodySchema.parse(request.body);
    const listing = await prisma.listing.create({
      data: {
        ...data,
        sellerId: (request as any).user.id,
        status: 'DRAFT',
      }
    });
    return listing;
  });
}
