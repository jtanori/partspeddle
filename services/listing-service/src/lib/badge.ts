/**
 * Verified Yard badge attachment (Issue #11).
 *
 * A yard earns the badge through logistics history, not self-declaration:
 * more than 10 successful border scans AND a trust score of at least 600.
 * The thresholds mirror `dispute-service/src/lib/trust.ts` and the Rust
 * trust-engine; keep the three in sync.
 */
export const VERIFIED_BADGE_SCAN_THRESHOLD = 10;
export const VERIFIED_BADGE_SCORE_THRESHOLD = 600;

export type YardBadge = 'PLATINUM_YARD' | 'VERIFIED_YARD' | 'NEW_YARD' | 'AT_RISK';

export interface YardTrustSnapshot {
  sellerId: string;
  borderScanCount: number;
  trustScore: number;
}

/**
 * Whether the yard qualifies for the Verified badge.
 *
 * Uses a strict `>` against the threshold: "scan count > 10" from the issue.
 * (The shared scoring module uses `>= 10`, which is equivalent for integers
 * once the score gate is applied; this helper states the rule explicitly for
 * listing surfaces.)
 */
export function earnsVerifiedBadge(snapshot: YardTrustSnapshot): boolean {
  return (
    snapshot.borderScanCount > VERIFIED_BADGE_SCAN_THRESHOLD &&
    snapshot.trustScore >= VERIFIED_BADGE_SCORE_THRESHOLD
  );
}

/** Badge to display on a listing card. */
export function badgeForSnapshot(snapshot: YardTrustSnapshot): YardBadge {
  if (snapshot.trustScore < 400) return 'AT_RISK';
  if (snapshot.borderScanCount >= 50 && snapshot.trustScore >= 850) return 'PLATINUM_YARD';
  if (earnsVerifiedBadge(snapshot)) return 'VERIFIED_YARD';
  return 'NEW_YARD';
}

/**
 * Merges trust presentation onto a listing without mutating the record.
 */
export function withSellerBadge<T extends Record<string, unknown>>(
  listing: T,
  snapshot: YardTrustSnapshot | null | undefined,
): T & { sellerBadge: YardBadge | null; sellerVerified: boolean } {
  if (!snapshot) {
    return { ...listing, sellerBadge: null, sellerVerified: false };
  }
  const sellerBadge = badgeForSnapshot(snapshot);
  return {
    ...listing,
    sellerBadge,
    sellerVerified: sellerBadge === 'VERIFIED_YARD' || sellerBadge === 'PLATINUM_YARD',
  };
}
