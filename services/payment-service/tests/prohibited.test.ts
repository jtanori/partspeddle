import { describe, expect, it } from 'vitest';
import {
  PROHIBITED_HTS,
  PROHIBITED_ITEM_CODE,
  PROHIBITED_ITEM_STATUS,
  checkProhibited,
  isProhibited,
  normalizeHtsCode,
} from '../src/lib/prohibited';

describe('prohibited HTS guard', () => {
  it('acceptance: 8421.39 blocks checkout with 403 PROHIBITED_ITEM', () => {
    const result = checkProhibited({ htsCode: '8421.39' });
    expect(result.prohibited).toBe(true);
    expect(result.status).toBe(403);
    expect(result.code).toBe('PROHIBITED_ITEM');
    expect(result.message).toContain('cross-border');
    expect(PROHIBITED_ITEM_CODE).toBe('PROHIBITED_ITEM');
    expect(PROHIBITED_ITEM_STATUS).toBe(403);
  });

  it('acceptance: 8708.95 blocks checkout', () => {
    expect(checkProhibited({ htsCode: '8708.95' }).prohibited).toBe(true);
  });

  it('blocks subheadings, not just the bare heading', () => {
    // Regression: the old `PROHIBITED_HTS.includes(code)` check let these through.
    expect(isProhibited('8421.39.01')).toBe(true);
    expect(isProhibited('8421.39.00.00')).toBe(true);
    expect(isProhibited('8708.95.10')).toBe(true);
    expect(isProhibited('842139')).toBe(true);
    expect(isProhibited('8708-95')).toBe(true);
  });

  it('blocks listings explicitly flagged isProhibited', () => {
    expect(checkProhibited({ htsCode: null, isProhibited: true }).prohibited).toBe(true);
  });

  it('allows sibling headings that are legal', () => {
    expect(isProhibited('8421.21')).toBe(false);
    expect(isProhibited('8708.29')).toBe(false);
    expect(isProhibited('8708.99')).toBe(false);
    expect(checkProhibited({ htsCode: '8708.29' }).prohibited).toBe(false);
  });

  it('allows listings without an HTS code', () => {
    expect(checkProhibited({ htsCode: null }).prohibited).toBe(false);
    expect(checkProhibited({}).prohibited).toBe(false);
    expect(isProhibited(undefined)).toBe(false);
    expect(isProhibited('')).toBe(false);
  });

  it('normalises codes consistently', () => {
    expect(normalizeHtsCode('8421390000')).toBe('8421.39.00.00');
    expect(normalizeHtsCode(' 8708.95 ')).toBe('8708.95');
  });

  it('keeps the legacy PROHIBITED_HTS export for existing callers', () => {
    expect(PROHIBITED_HTS).toEqual(['8421.39', '8708.95']);
  });

  describe('flagged listings without a matching HTS code', () => {
    // Regression: checkout called checkProhibited({ htsCode }) only, so a
    // listing flagged isProhibited with a null/other code reached payment.
    it('blocks when isProhibited is set and htsCode is null', () => {
      const result = checkProhibited({ htsCode: null, isProhibited: true });
      expect(result.prohibited).toBe(true);
      expect(result.status).toBe(PROHIBITED_ITEM_STATUS);
      expect(result.code).toBe(PROHIBITED_ITEM_CODE);
    });

    it('blocks when isProhibited is set and htsCode is unrelated', () => {
      expect(checkProhibited({ htsCode: '8708.99.81', isProhibited: true }).prohibited).toBe(true);
    });

    it('allows a clean listing with no flag and a permitted code', () => {
      expect(checkProhibited({ htsCode: '8708.99.81', isProhibited: false }).prohibited).toBe(
        false,
      );
    });

    it('blocks on the code even when the flag is false', () => {
      expect(checkProhibited({ htsCode: '8421.39', isProhibited: false }).prohibited).toBe(true);
    });
  });
});
