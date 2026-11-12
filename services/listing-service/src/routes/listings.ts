import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '@partspeddle/db';
import { resolveListingCompliance } from '../lib/compliance';

export const CreateListingSchema = z.object({
  title: z.string().min(10),
  description: z.string().max(5000).optional(),
  price: z.number().positive(),
  vehicleId: z.string().uuid(),
  partCategoryId: z.string().uuid(),
  condition: z
    .enum(['NEW_OEM', 'USED_OEM_A', 'USED_OEM_B', 'USED_OEM_C', 'FOR_PARTS_ONLY'])
    .default('USED_OEM_A'),
  oemPartNumber: z.string().max(50).optional(),
  htsCode: z.string().optional(),
  weightKg: z.number().positive().optional(),
  lengthCm: z.number().int().positive().optional(),
  widthCm: z.number().int().positive().optional(),
  heightCm: z.number().int().positive().optional(),
});

export type CreateListingInput = z.infer<typeof CreateListingSchema>;

export async function listingRoutes(fastify: FastifyInstance) {
  fastify.post('/', async (request, reply) => {
    const parsed = CreateListingSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        error: 'Validation failed',
        code: 'VALIDATION_ERROR',
        details: parsed.error.flatten(),
      });
    }

    const data = parsed.data;
    const compliance = resolveListingCompliance(data.htsCode);

    const listing = await prisma.listing.create({
      data: {
        title: data.title,
        description: data.description ?? '',
        price: data.price,
        vehicleId: data.vehicleId,
        partCategoryId: data.partCategoryId,
        condition: data.condition,
        oemPartNumber: data.oemPartNumber,
        htsCode: compliance.htsCode,
        weightKg: data.weightKg,
        lengthCm: data.lengthCm,
        widthCm: data.widthCm,
        heightCm: data.heightCm,
        sellerId: (request as unknown as { user: { sub: string } }).user.sub,
        status: compliance.status,
        isProhibited: compliance.isProhibited,
      },
    });

    return reply.code(201).send({ ...listing, isProhibited: compliance.isProhibited });
  });
}
