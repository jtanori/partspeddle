/**
 * Harmonized Tariff Schedule lookups and cross-border compliance.
 *
 * NON-NEGOTIABLE BUSINESS RULE: HTS 8421.39 (catalytic converters) and
 * 8708.95 (airbag assemblies) may never be sold cross-border. Any attempt to
 * check out such an item must fail with HTTP 403 `PROHIBITED_ITEM`.
 */

export const PROHIBITED_ITEM_CODE = 'PROHIBITED_ITEM';
export const PROHIBITED_ITEM_STATUS = 403;

export interface HtsEntry {
  /** Dotted heading, subheading or national statistical suffix. */
  code: string;
  description: string;
  /** Ad valorem duty rate, e.g. 0.025 for 2.5%. */
  dutyRate: number;
  prohibited: boolean;
}

/**
 * Prohibited headings.
 *
 * `prefix: true` means the whole heading is banned (all subheadings), which is
 * how 8421.39 and 8708.95 are enforced: `8421.39.01` and `8708.95.10` both
 * match, as does the bare heading.
 */
interface ProhibitedHeading {
  code: string;
  description: string;
  prefix: boolean;
}

export const PROHIBITED_HEADINGS: ProhibitedHeading[] = [
  {
    code: '8421.39',
    description: 'Machinery and apparatus for filtering or purifying gases — catalytic converters',
    prefix: true,
  },
  {
    code: '8708.95',
    description: 'Safety airbags with inflater system; parts thereof',
    prefix: true,
  },
];

/** Reference rows seeded into the `HtsReference` table. */
export const HTS_REFERENCE: HtsEntry[] = [
  ...PROHIBITED_HEADINGS.map((h) => ({
    code: h.code,
    description: h.description,
    dutyRate: 0,
    prohibited: true,
  })),
  {
    code: '8708.29',
    description: 'Other parts and accessories of bodies (bumpers, doors, fenders)',
    dutyRate: 0.025,
    prohibited: false,
  },
  {
    code: '8708.99',
    description: 'Other parts and accessories of motor vehicles',
    dutyRate: 0.025,
    prohibited: false,
  },
  {
    code: '8407.34',
    description: 'Reciprocating piston engines of a cylinder capacity exceeding 1,000 cc',
    dutyRate: 0.025,
    prohibited: false,
  },
  {
    code: '8501.10',
    description: 'Motors of an output not exceeding 37.5 W',
    dutyRate: 0.026,
    prohibited: false,
  },
  {
    code: '8511.10',
    description: 'Spark-ignition internal combustion engine ignition equipment',
    dutyRate: 0.0,
    prohibited: false,
  },
];

/** Strips whitespace and normalises `842139`/`8421.39.01` to dotted form. */
export function normalizeHtsCode(code: string): string {
  const digits = code.replace(/[^0-9]/g, '');
  if (digits.length === 0) return '';
  if (digits.length <= 4) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 4)}.${digits.slice(4)}`;
  if (digits.length <= 8) return `${digits.slice(0, 4)}.${digits.slice(4, 6)}.${digits.slice(6)}`;
  return `${digits.slice(0, 4)}.${digits.slice(4, 6)}.${digits.slice(6, 8)}.${digits.slice(8)}`;
}

/** The 4-digit chapter heading for a code, e.g. `8421.39.01` -> `8421`. */
export function headingOf(code: string): string {
  return normalizeHtsCode(code).split('.')[0] ?? '';
}

/** Returns the prohibition rule matching `code`, if any. */
export function matchProhibitedHeading(code: string): ProhibitedHeading | null {
  const normalized = normalizeHtsCode(code);
  if (normalized.length === 0) return null;

  for (const heading of PROHIBITED_HEADINGS) {
    if (normalized === heading.code) return heading;
    // `prefix` bans the heading and every subheading beneath it.
    if (heading.prefix && normalized.startsWith(`${heading.code}.`)) return heading;
  }
  return null;
}

export function isProhibited(code: string): boolean {
  return matchProhibitedHeading(code) !== null;
}

/** Looks up a full reference entry, falling back to the prohibition rules. */
export function lookupHts(code: string): HtsEntry | null {
  const normalized = normalizeHtsCode(code);
  if (normalized.length === 0) return null;

  const exact = HTS_REFERENCE.find((e) => e.code === normalized);
  if (exact) return exact;

  const prohibited = matchProhibitedHeading(normalized);
  if (prohibited) {
    return { code: normalized, description: prohibited.description, dutyRate: 0, prohibited: true };
  }

  // Unknown codes are not presumed permitted — duty is 0 and the caller decides.
  return null;
}

export class ProhibitedItemError extends Error {
  readonly code = PROHIBITED_ITEM_CODE;
  readonly status = PROHIBITED_ITEM_STATUS;

  constructor(public readonly htsCode: string) {
    super(
      `HTS ${normalizeHtsCode(htsCode)} is prohibited from cross-border sale ` +
        `(catalytic converters and airbags cannot be exported)`,
    );
    this.name = 'ProhibitedItemError';
  }
}

/**
 * Checkout guard. Throws `ProhibitedItemError` (403 PROHIBITED_ITEM) for
 * banned HTS codes, and for listings explicitly flagged as prohibited.
 */
export function assertCheckoutAllowed(item: {
  htsCode?: string | null;
  isProhibited?: boolean;
}): void {
  if (item.isProhibited) {
    throw new ProhibitedItemError(item.htsCode ?? 'unknown');
  }
  if (item.htsCode && isProhibited(item.htsCode)) {
    throw new ProhibitedItemError(item.htsCode);
  }
}

/**
 * Computes the duty owed on a cross-border order.
 *
 * @param customsValueUsd declared value of the goods in USD
 * @param htsCode         code determining the ad valorem rate
 * @param usmcaEligible   USMCA-origin goods enter duty-free (Article 2.4)
 */
export function calculateDuty(
  customsValueUsd: number,
  htsCode: string,
  usmcaEligible = false,
): { dutyRate: number; dutyUsd: number; usmcaApplied: boolean } {
  if (!Number.isFinite(customsValueUsd) || customsValueUsd < 0) {
    throw new RangeError('customsValueUsd must be a non-negative finite number');
  }

  assertCheckoutAllowed({ htsCode });

  if (usmcaEligible) {
    return { dutyRate: 0, dutyUsd: 0, usmcaApplied: true };
  }

  const entry = lookupHts(htsCode);
  const dutyRate = entry?.dutyRate ?? 0;
  const dutyUsd = Math.round(customsValueUsd * dutyRate * 100) / 100;

  return { dutyRate, dutyUsd, usmcaApplied: false };
}
