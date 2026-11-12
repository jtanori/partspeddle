import { describe, expect, it } from 'vitest';
import {
  PROHIBITED_ITEM_CODE,
  PROHIBITED_ITEM_STATUS,
  ProhibitedItemError,
  assertCheckoutAllowed,
  calculateDuty,
  headingOf,
  isProhibited,
  lookupHts,
  matchProhibitedHeading,
  normalizeHtsCode,
} from './hts';

describe('HTS code normalisation', () => {
  it.each([
    ['8421.39', '8421.39'],
    ['842139', '8421.39'],
    ['8421.39.00', '8421.39.00'],
    ['8421390000', '8421.39.00.00'],
    [' 8708.95 ', '8708.95'],
    ['8708-95', '8708.95'],
  ])('%s -> %s', (input, expected) => {
    expect(normalizeHtsCode(input)).toBe(expected);
  });

  it('returns empty for input with no digits', () => {
    expect(normalizeHtsCode('abc')).toBe('');
    expect(normalizeHtsCode('')).toBe('');
  });

  it('extracts the chapter heading', () => {
    expect(headingOf('8421.39.00')).toBe('8421');
  });
});

describe('prohibited goods (non-negotiable business rule)', () => {
  it('acceptance: 8421.39 (catalytic converters) is prohibited', () => {
    expect(isProhibited('8421.39')).toBe(true);
    expect(matchProhibitedHeading('8421.39')?.code).toBe('8421.39');
  });

  it('acceptance: 8708.95 (airbags) is prohibited', () => {
    expect(isProhibited('8708.95')).toBe(true);
    expect(matchProhibitedHeading('8708.95')?.code).toBe('8708.95');
  });

  it('bans every subheading beneath a prohibited heading', () => {
    expect(isProhibited('8421.39.01')).toBe(true);
    expect(isProhibited('8421.39.00.10')).toBe(true);
    expect(isProhibited('8708.95.10')).toBe(true);
    expect(isProhibited('870895')).toBe(true);
  });

  it('does not over-match sibling headings', () => {
    // 8421.21 (filtering water) and 8708.29 (body parts) are legal.
    expect(isProhibited('8421.21')).toBe(false);
    expect(isProhibited('8708.29')).toBe(false);
    expect(isProhibited('8708.99')).toBe(false);
    expect(isProhibited('8421.4')).toBe(false);
  });

  it('treats unknown/empty codes as not prohibited', () => {
    expect(isProhibited('')).toBe(false);
    expect(isProhibited('9999.99')).toBe(false);
  });
});

describe('checkout guard', () => {
  it('blocks a catalytic converter with 403 PROHIBITED_ITEM', () => {
    let caught: unknown;
    try {
      assertCheckoutAllowed({ htsCode: '8421.39.00' });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(ProhibitedItemError);
    const error = caught as ProhibitedItemError;
    expect(error.code).toBe('PROHIBITED_ITEM');
    expect(error.status).toBe(403);
    expect(PROHIBITED_ITEM_CODE).toBe('PROHIBITED_ITEM');
    expect(PROHIBITED_ITEM_STATUS).toBe(403);
    expect(error.message).toContain('8421.39');
  });

  it('blocks an airbag', () => {
    expect(() => assertCheckoutAllowed({ htsCode: '8708.95' })).toThrow(ProhibitedItemError);
  });

  it('blocks a listing flagged isProhibited even without a code', () => {
    expect(() => assertCheckoutAllowed({ htsCode: null, isProhibited: true })).toThrow(
      ProhibitedItemError,
    );
  });

  it('allows permitted codes', () => {
    expect(() => assertCheckoutAllowed({ htsCode: '8708.29' })).not.toThrow();
    expect(() => assertCheckoutAllowed({ htsCode: null })).not.toThrow();
    expect(() => assertCheckoutAllowed({ isProhibited: false })).not.toThrow();
  });
});

describe('HTS reference lookup', () => {
  it('seeds both prohibited headings as prohibited', () => {
    expect(lookupHts('8421.39')?.prohibited).toBe(true);
    expect(lookupHts('8708.95')?.prohibited).toBe(true);
  });

  it('returns duty rates for permitted codes', () => {
    const entry = lookupHts('8708.29');
    expect(entry?.prohibited).toBe(false);
    expect(entry?.dutyRate).toBe(0.025);
  });

  it('resolves subheadings of a known heading', () => {
    expect(lookupHts('8421.39.01')?.prohibited).toBe(true);
  });

  it('returns null for codes it does not know', () => {
    expect(lookupHts('9999.99')).toBeNull();
    expect(lookupHts('')).toBeNull();
  });
});

describe('duty calculation', () => {
  it('charges the ad valorem rate', () => {
    const { dutyRate, dutyUsd, usmcaApplied } = calculateDuty(1000, '8708.29');
    expect(dutyRate).toBe(0.025);
    expect(dutyUsd).toBe(25);
    expect(usmcaApplied).toBe(false);
  });

  it('rounds to cents', () => {
    expect(calculateDuty(33.33, '8708.29').dutyUsd).toBe(0.83);
  });

  it('is duty-free for USMCA-origin goods', () => {
    expect(calculateDuty(1000, '8708.29', true)).toEqual({
      dutyRate: 0,
      dutyUsd: 0,
      usmcaApplied: true,
    });
  });

  it('still refuses prohibited goods, even with USMCA origin', () => {
    expect(() => calculateDuty(1000, '8421.39', true)).toThrow(ProhibitedItemError);
  });

  it('rejects negative or non-finite customs values', () => {
    expect(() => calculateDuty(-1, '8708.29')).toThrow(RangeError);
    expect(() => calculateDuty(Number.NaN, '8708.29')).toThrow(RangeError);
  });
});
