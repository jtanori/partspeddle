/**
 * Checkout guard for HTS-prohibited goods.
 *
 * NON-NEGOTIABLE: HTS 8421.39 (catalytic converters) and 8708.95 (airbags) may
 * never be sold cross-border. This module mirrors `@partspeddle/catalog`'s
 * `hts.ts` so the payment service has no build-time dependency on the catalog
 * package, but the rule itself lives in one place semantically.
 *
 * The previous implementation used `PROHIBITED_HTS.includes(code)`, which only
 * matched the bare 6-digit heading — `8421.39.01`, `8708.95.10` and
 * `8421.39.00.00` all slipped through.
 */

export const PROHIBITED_ITEM_CODE = 'PROHIBITED_ITEM';
export const PROHIBITED_ITEM_STATUS = 403;

/** Headings banned in their entirety (all subheadings and suffixes). */
export const PROHIBITED_HEADINGS = ['8421.39', '8708.95'] as const;

/** Kept for backwards compatibility with existing imports. */
export const PROHIBITED_HTS: string[] = [...PROHIBITED_HEADINGS];

/** Normalises `842139`, `8421.39.01` and `8421-39` to dotted form. */
export function normalizeHtsCode(code: string): string {
  const digits = code.replace(/[^0-9]/g, '');
  if (digits.length === 0) return '';
  if (digits.length <= 4) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 4)}.${digits.slice(4)}`;
  if (digits.length <= 8) return `${digits.slice(0, 4)}.${digits.slice(4, 6)}.${digits.slice(6)}`;
  return `${digits.slice(0, 4)}.${digits.slice(4, 6)}.${digits.slice(6, 8)}.${digits.slice(8)}`;
}

/** True when `code` is, or is beneath, a prohibited heading. */
export function isProhibited(code: string | null | undefined): boolean {
  if (!code) return false;
  const normalized = normalizeHtsCode(code);
  if (normalized.length === 0) return false;

  return PROHIBITED_HEADINGS.some(
    (heading) => normalized === heading || normalized.startsWith(`${heading}.`),
  );
}

export interface ProhibitedCheckResult {
  prohibited: boolean;
  status?: number;
  code?: string;
  message?: string;
}

/**
 * Evaluates a listing for cross-border eligibility.
 *
 * Returns a 403 payload shape rather than throwing so route handlers can
 * `reply.code(result.status).send(result)` directly.
 */
export function checkProhibited(item: {
  htsCode?: string | null;
  isProhibited?: boolean | null;
}): ProhibitedCheckResult {
  if (item.isProhibited || isProhibited(item.htsCode)) {
    return {
      prohibited: true,
      status: PROHIBITED_ITEM_STATUS,
      code: PROHIBITED_ITEM_CODE,
      message: 'Used catalytic converters and airbags cannot be shipped cross-border.',
    };
  }
  return { prohibited: false };
}
