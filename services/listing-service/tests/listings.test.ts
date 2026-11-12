import { describe, expect, it } from 'vitest';
import { resolveListingCompliance } from '../src/lib/compliance';

/**
 * Acceptance (Issue #4):
 *   Given a seller creating a listing
 *   When seller enters HTS code 8421.39
 *   Then system marks listing as 'isProhibited = true' and blocks checkout
 */
describe('listing HTS compliance', () => {
  it('flags 8421.39 (catalytic converters) as prohibited', () => {
    const result = resolveListingCompliance('8421.39');
    expect(result.isProhibited).toBe(true);
    expect(result.crossBorderEligible).toBe(false);
    expect(result.htsCode).toBe('8421.39');
  });

  it('flags 8708.95 (airbags) as prohibited', () => {
    expect(resolveListingCompliance('8708.95').isProhibited).toBe(true);
  });

  it('flags prohibited subheadings too', () => {
    expect(resolveListingCompliance('8421.39.01').isProhibited).toBe(true);
    expect(resolveListingCompliance('870895').isProhibited).toBe(true);
  });

  it('normalises the stored code', () => {
    expect(resolveListingCompliance('842139').htsCode).toBe('8421.39');
    expect(resolveListingCompliance(' 8708.95 ').htsCode).toBe('8708.95');
  });

  it('leaves legal codes cross-border eligible', () => {
    const result = resolveListingCompliance('8708.29');
    expect(result.isProhibited).toBe(false);
    expect(result.crossBorderEligible).toBe(true);
  });

  it('treats a missing HTS code as eligible', () => {
    const result = resolveListingCompliance(undefined);
    expect(result.isProhibited).toBe(false);
    expect(result.htsCode).toBeNull();
    expect(result.crossBorderEligible).toBe(true);
  });

  it('always creates listings as DRAFT', () => {
    expect(resolveListingCompliance('8421.39').status).toBe('DRAFT');
    expect(resolveListingCompliance('8708.29').status).toBe('DRAFT');
  });
});
