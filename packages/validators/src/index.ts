import { z } from 'zod';

// ─── Common ─────────────────────────────────────────

export const UuidSchema = z.string().uuid();

// Normalise BEFORE validating: Zod applies checks in declaration order, so
// `.email()` first would reject "  Juan@Example.COM " because of the spaces.
export const EmailSchema = z.string().trim().toLowerCase().max(255).email('Invalid email address');

export const PasswordSchema = z
  .string()
  .min(12, 'Password must be at least 12 characters')
  .max(128, 'Password must be at most 128 characters')
  .regex(/[A-Z]/, 'Password must contain an uppercase letter')
  .regex(/[a-z]/, 'Password must contain a lowercase letter')
  .regex(/[0-9]/, 'Password must contain a number');

export const CountrySchema = z.enum(['US', 'CA', 'MX']);
export const LanguageSchema = z.enum(['EN', 'ES', 'FR']);
export const UserRoleSchema = z.enum(['BUYER', 'SELLER', 'ADMIN']);

// ─── VIN ────────────────────────────────────────────

export const VinSchema = z
  .string()
  .length(17, 'VIN must be exactly 17 characters')
  .regex(/^[A-HJ-NPR-Z0-9]+$/i, 'VIN contains invalid characters (I, O, Q not allowed)')
  .transform((v) => v.toUpperCase());

// ─── Auth ───────────────────────────────────────────

export const RegisterBuyerSchema = z.object({
  email: EmailSchema,
  password: PasswordSchema,
  firstName: z.string().min(1).max(100).trim(),
  lastName: z.string().min(1).max(100).trim(),
  country: CountrySchema,
  preferredLang: LanguageSchema.default('EN'),
  acceptTerms: z.literal(true, {
    errorMap: () => ({ message: 'You must accept the terms and conditions' }),
  }),
});

export const RegisterSellerSchema = z.object({
  email: EmailSchema,
  password: PasswordSchema,
  businessName: z.string().min(2).max(200).trim(),
  businessTaxId: z.string().max(50).optional(),
  businessPhone: z.string().min(7).max(20),
  yardAddressLine1: z.string().min(5).max(200),
  yardAddressLine2: z.string().max(200).optional(),
  yardCity: z.string().min(2).max(100),
  yardState: z.string().min(2).max(100),
  yardPostalCode: z.string().min(3).max(20),
  yardCountry: CountrySchema,
  preferredLang: LanguageSchema.default('ES'),
  acceptTerms: z.literal(true),
  acceptSellerAgreement: z.literal(true),
});

export const LoginSchema = z.object({
  email: EmailSchema,
  password: z.string().min(1),
});

export const RefreshTokenSchema = z.object({
  refreshToken: z.string().min(10),
});

export const EmailVerificationSchema = z.object({
  token: z.string().min(10),
});

export const RequestPasswordResetSchema = z.object({
  email: EmailSchema,
});

export const ResetPasswordSchema = z.object({
  token: z.string().min(10),
  newPassword: PasswordSchema,
});

export const ChangePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: PasswordSchema,
});

// ─── Profiles ───────────────────────────────────────

export const UpdateBuyerProfileSchema = z.object({
  firstName: z.string().min(1).max(100).trim().optional(),
  lastName: z.string().min(1).max(100).trim().optional(),
  phoneNumber: z.string().min(7).max(20).optional(),
  preferredLang: LanguageSchema.optional(),
});

export const AddressSchema = z.object({
  label: z.string().min(1).max(50),
  recipientName: z.string().min(1).max(200),
  line1: z.string().min(5).max(200),
  line2: z.string().max(200).optional(),
  city: z.string().min(2).max(100),
  state: z.string().min(2).max(100),
  postalCode: z.string().min(3).max(20),
  country: CountrySchema,
  phoneNumber: z.string().min(7).max(20).optional(),
  isDefault: z.boolean().default(false),
});

export const SavedVehicleSchema = z.object({
  label: z.string().min(1).max(100),
  make: z.string().min(1).max(50),
  model: z.string().min(1).max(100),
  year: z
    .number()
    .int()
    .min(1900)
    .max(new Date().getFullYear() + 2),
  trim: z.string().max(100).optional(),
  vin: VinSchema.optional(),
  mileageKm: z.number().int().nonnegative().optional(),
  notes: z.string().max(1000).optional(),
});

// ─── Listings (placeholder for Sprint 3) ────────────

export const PartConditionSchema = z.enum([
  'oem_used',
  'oem_refurbished',
  'new_old_stock',
  'core_only',
]);

export const ListingCreateSchema = z.object({
  partNumber: z.string().max(50).optional(),
  category: z.string().min(1),
  condition: PartConditionSchema,
  priceUsd: z.number().positive().max(100000),
  mileageKm: z.number().int().nonnegative().optional(),
  description: z.string().max(5000).optional(),
  compatibleVehicles: z.array(UuidSchema).min(1),
  photos: z.array(z.string().url()).min(1).max(10),
});

// ─── Type exports ───────────────────────────────────

export type RegisterBuyer = z.infer<typeof RegisterBuyerSchema>;
export type RegisterSeller = z.infer<typeof RegisterSellerSchema>;
export type Login = z.infer<typeof LoginSchema>;
export type UpdateBuyerProfile = z.infer<typeof UpdateBuyerProfileSchema>;
export type Address = z.infer<typeof AddressSchema>;
export type SavedVehicle = z.infer<typeof SavedVehicleSchema>;
export type ListingCreate = z.infer<typeof ListingCreateSchema>;
