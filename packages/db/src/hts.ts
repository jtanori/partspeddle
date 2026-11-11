/**
 * HTS reference data access for services that only need the prohibition rule.
 * The rule itself is shared with `@partspeddle/catalog`'s `hts.ts`.
 */

export interface HtsRow {
  code: string;
  description: string;
  dutyRate: number;
  isProhibited: boolean;
}

export const PROHIBITED_HTS_CODES = ['8421.39', '8708.95'] as const;

export function normalizeHtsCode(code: string): string {
  const digits = code.replace(/[^0-9]/g, '');
  if (digits.length === 0) return '';
  if (digits.length <= 4) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 4)}.${digits.slice(4)}`;
  if (digits.length <= 8) return `${digits.slice(0, 4)}.${digits.slice(4, 6)}.${digits.slice(6)}`;
  return `${digits.slice(0, 4)}.${digits.slice(4, 6)}.${digits.slice(6, 8)}.${digits.slice(8)}`;
}

/** True for 8421.39 / 8708.95 and every subheading beneath them. */
export function isProhibitedHts(code: string | null | undefined): boolean {
  if (!code) return false;
  const normalized = normalizeHtsCode(code);
  if (!normalized) return false;
  return PROHIBITED_HTS_CODES.some(
    (heading) => normalized === heading || normalized.startsWith(`${heading}.`),
  );
}
