import { describe, expect, it } from 'vitest';
import {
  EmailSchema,
  LoginSchema,
  PasswordSchema,
  RegisterBuyerSchema,
  RegisterSellerSchema,
  SavedVehicleSchema,
  VinSchema,
} from './index';

describe('EmailSchema', () => {
  it('normalises case and trims whitespace', () => {
    const parsed = EmailSchema.parse('  Juan@Example.COM ');
    expect(parsed).toBe('juan@example.com');
  });

  it('rejects malformed addresses', () => {
    expect(EmailSchema.safeParse('not-an-email').success).toBe(false);
  });
});

describe('PasswordSchema', () => {
  // Issue #2: 12 character minimum, mixed case, at least one digit.
  it.each([
    ['SecurePass123!', true],
    ['short1A', false], // under 12 chars
    ['alllowercase123', false], // no uppercase
    ['ALLUPPERCASE123', false], // no lowercase
    ['NoDigitsHere!!', false], // no digit
  ])('%s -> %s', (password, valid) => {
    expect(PasswordSchema.safeParse(password).success).toBe(valid);
  });

  it('rejects passwords over 128 characters', () => {
    expect(PasswordSchema.safeParse(`Aa1${'x'.repeat(130)}`).success).toBe(false);
  });
});

describe('VinSchema', () => {
  it('accepts a valid 17-char VIN and uppercases it', () => {
    expect(VinSchema.parse('1hgcm82633a004352')).toBe('1HGCM82633A004352');
  });

  it('rejects VINs containing I, O or Q', () => {
    expect(VinSchema.safeParse('1HGCM82633A00435I').success).toBe(false);
    expect(VinSchema.safeParse('1HGCM82633A00435O').success).toBe(false);
    expect(VinSchema.safeParse('1HGCM82633A00435Q').success).toBe(false);
  });

  it('rejects VINs that are not exactly 17 characters', () => {
    expect(VinSchema.safeParse('1HGCM82633A00435').success).toBe(false);
  });
});

describe('RegisterBuyerSchema', () => {
  const valid = {
    email: 'juan@example.com',
    password: 'SecurePass123!',
    firstName: 'Juan',
    lastName: 'García',
    country: 'US',
    acceptTerms: true,
  };

  it('accepts a minimal valid payload and defaults the language', () => {
    const parsed = RegisterBuyerSchema.parse(valid);
    expect(parsed.preferredLang).toBe('EN');
  });

  it('requires explicit terms acceptance', () => {
    expect(RegisterBuyerSchema.safeParse({ ...valid, acceptTerms: false }).success).toBe(false);
    expect(RegisterBuyerSchema.safeParse({ ...valid, acceptTerms: undefined }).success).toBe(false);
  });

  it('rejects a weak password', () => {
    expect(RegisterBuyerSchema.safeParse({ ...valid, password: 'weak' }).success).toBe(false);
  });

  it('restricts country to US/CA/MX', () => {
    expect(RegisterBuyerSchema.safeParse({ ...valid, country: 'FR' }).success).toBe(false);
  });
});

describe('RegisterSellerSchema', () => {
  const valid = {
    email: 'yard@tjparts.mx',
    password: 'YardPass123!',
    businessName: 'TJ Auto Parts',
    businessPhone: '+526641234567',
    yardAddressLine1: 'Blvd. Agua Caliente 1234',
    yardCity: 'Tijuana',
    yardState: 'BC',
    yardPostalCode: '22014',
    yardCountry: 'MX',
    acceptTerms: true,
    acceptSellerAgreement: true,
  };

  it('accepts a Mexican yard and defaults to Spanish', () => {
    const parsed = RegisterSellerSchema.parse(valid);
    expect(parsed.preferredLang).toBe('ES');
    expect(parsed.yardCountry).toBe('MX');
  });

  it('requires the seller agreement', () => {
    expect(RegisterSellerSchema.safeParse({ ...valid, acceptSellerAgreement: false }).success).toBe(
      false,
    );
  });
});

describe('SavedVehicleSchema', () => {
  it('rejects model years far in the future', () => {
    const result = SavedVehicleSchema.safeParse({
      label: 'My truck',
      make: 'Toyota',
      model: 'Tacoma',
      year: new Date().getFullYear() + 10,
    });
    expect(result.success).toBe(false);
  });
});

describe('LoginSchema', () => {
  it('lowercases the email but leaves the password intact', () => {
    const parsed = LoginSchema.parse({ email: 'USER@Example.com', password: 'CaSeSensitive1!' });
    expect(parsed.email).toBe('user@example.com');
    expect(parsed.password).toBe('CaSeSensitive1!');
  });
});
