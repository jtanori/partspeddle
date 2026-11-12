/**
 * Listing compliance rules (Issue #4).
 *
 * Kept free of database imports so the prohibition logic is testable without a
 * live Prisma engine.
 */
import { isProhibitedHts, normalizeHtsCode } from '@partspeddle/db/hts';

export interface ListingCompliance {
  htsCode: string | null;
  isProhibited: boolean;
  status: 'DRAFT';
  crossBorderEligible: boolean;
}

/**
 * Given a seller's HTS code, decide how the listing must be stored.
 *
 * Prohibited goods are *flagged*, not rejected — the listing stays usable for
 * domestic trade and the flag blocks cross-border checkout.
 */
export function resolveListingCompliance(htsCode?: string | null): ListingCompliance {
  const normalized = htsCode ? normalizeHtsCode(htsCode) : null;
  const isProhibited = normalized ? isProhibitedHts(normalized) : false;

  return {
    htsCode: normalized || null,
    isProhibited,
    status: 'DRAFT',
    crossBorderEligible: !isProhibited,
  };
}
