/**
 * Logistics-backed trust scoring and dispute escrow freezes (Issue #11).
 *
 * Trust is earned by *shipping parts across the border*, not by self-reported
 * profile fields: every successful border scan counts, every open dispute and
 * every late delivery costs. Scores are computed here so both the Rust
 * trust-engine (:5008) and the TypeScript services agree on the formula.
 */

/** Score range. */
export const MIN_TRUST_SCORE = 0;
export const MAX_TRUST_SCORE = 1000;

/** Baselines and weights — tune here, never inline at call sites. */
export const SCORING = {
  /** Every seller starts here before any logistics history exists. */
  baseScore: 500,
  /** Points per completed border crossing. */
  perBorderScan: 10,
  /** Cap on the scan contribution, so age cannot trump reliability. */
  maxScanBonus: 300,
  /** Points per resolved-without-refund dispute. */
  perResolvedDispute: 15,
  /** Points removed per open dispute. */
  openDisputePenalty: 50,
  /** Points removed per dispute resolved in the buyer's favour (refund). */
  refundedDisputePenalty: 100,
  /** Points removed per day beyond the promised border crossing. */
  perLateDayPenalty: 5,
  /** Bound on the lateness penalty. */
  maxLatePenalty: 150,
  /** Scan count that unlocks the Verified Yard badge. */
  verifiedBadgeScanThreshold: 10,
  /** Score needed alongside the scan count for the badge. */
  verifiedBadgeScoreThreshold: 600,
} as const;

export type Badge = 'PLATINUM_YARD' | 'VERIFIED_YARD' | 'NEW_YARD' | 'AT_RISK';

export interface SellerSignals {
  sellerId: string;
  /** Parcels that passed the Tijuana border scan. */
  borderScanCount: number;
  /** Mean days from sale to border scan. */
  avgDaysToBorder: number;
  /** Promised days-to-border for this yard's lane. */
  promisedDaysToBorder?: number;
  openDisputes: number;
  /** Disputes resolved in the buyer's favour. */
  refundedDisputes: number;
  /** Disputes resolved in the seller's favour. */
  wonDisputes: number;
  /** Total orders shipped, used to compute the dispute rate. */
  totalOrders: number;
}

export interface TrustAssessment {
  sellerId: string;
  score: number;
  badge: Badge;
  isVerified: boolean;
  /** Dispute rate in 0..1, 0 when there is no history. */
  disputeRate: number;
  /** Human-readable reasons, useful in the dashboard and for audits. */
  reasons: string[];
}

/** Coerces a possibly-garbage signal to a non-negative finite number. */
function safeNumber(value: number | undefined | null): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : 0;
}

function clamp(value: number): number {
  // Guard the extremes only: an intermediate NaN would mean the *inputs* were
  // bad, which `safeNumber` already handles. Collapsing NaN to the floor here
  // would silently give a good seller the worst possible score.
  if (!Number.isFinite(value)) return SCORING.baseScore;
  return Math.max(MIN_TRUST_SCORE, Math.min(MAX_TRUST_SCORE, Math.round(value)));
}

/**
 * Computes the trust score for a seller.
 *
 * base 500
 *   + min(scans * 10, 300)
 *   + wonDisputes * 15
 *   - openDisputes * 50
 *   - refundedDisputes * 100
 *   - min(max(0, avgDays - promised) * 5, 150)
 */
export function calculateTrustScore(signals: SellerSignals): number {
  const {
    baseScore,
    perBorderScan,
    maxScanBonus,
    perResolvedDispute,
    openDisputePenalty,
    refundedDisputePenalty,
    perLateDayPenalty,
    maxLatePenalty,
  } = SCORING;

  const scans = safeNumber(signals.borderScanCount);
  const scanBonus = Math.min(scans * perBorderScan, maxScanBonus);

  const wonDisputeBonus = safeNumber(signals.wonDisputes) * perResolvedDispute;
  const openPenalty = safeNumber(signals.openDisputes) * openDisputePenalty;
  const refundPenalty = safeNumber(signals.refundedDisputes) * refundedDisputePenalty;

  const promised = signals.promisedDaysToBorder ?? 7;
  const lateDays = Math.max(0, safeNumber(signals.avgDaysToBorder) - promised);
  const latePenalty = Math.min(lateDays * perLateDayPenalty, maxLatePenalty);

  return clamp(baseScore + scanBonus + wonDisputeBonus - openPenalty - refundPenalty - latePenalty);
}

/** Dispute rate in 0..1; zero history scores 0 rather than dividing by zero. */
export function disputeRate(signals: SellerSignals): number {
  if (signals.totalOrders <= 0) return 0;
  const disputed = signals.openDisputes + signals.refundedDisputes;
  return Math.min(1, Math.max(0, disputed / signals.totalOrders));
}

/** Badge tier. The Verified badge requires both scans and a decent score. */
export function badgeFor(score: number, signals: SellerSignals): Badge {
  if (score < 400) return 'AT_RISK';
  if (signals.borderScanCount >= 50 && score >= 850) return 'PLATINUM_YARD';
  if (
    signals.borderScanCount >= SCORING.verifiedBadgeScanThreshold &&
    score >= SCORING.verifiedBadgeScoreThreshold
  ) {
    return 'VERIFIED_YARD';
  }
  return 'NEW_YARD';
}

/** Full assessment used by the trust-engine and the yard dashboard. */
export function assessSeller(signals: SellerSignals): TrustAssessment {
  const score = calculateTrustScore(signals);
  const badge = badgeFor(score, signals);
  const reasons: string[] = [];

  reasons.push(`${signals.borderScanCount} border scan(s)`);
  if (signals.openDisputes > 0) reasons.push(`${signals.openDisputes} open dispute(s)`);
  if (signals.refundedDisputes > 0) reasons.push(`${signals.refundedDisputes} refunded dispute(s)`);
  if (signals.avgDaysToBorder > (signals.promisedDaysToBorder ?? 7)) {
    reasons.push(`avg ${signals.avgDaysToBorder.toFixed(1)} days to border`);
  }

  return {
    sellerId: signals.sellerId,
    score,
    badge,
    isVerified: badge === 'VERIFIED_YARD' || badge === 'PLATINUM_YARD',
    disputeRate: disputeRate(signals),
    reasons,
  };
}

// ─── Escrow freezes ──────────────────────────────────

export const FROZEN_ORDER_STATUS = 'DISPUTED';
export const DISPUTE_BLOCKING_STATUSES = ['OPEN', 'UNDER_REVIEW', 'RESOLVED_REFUND'] as const;

export type DisputeStatus =
  'OPEN' | 'UNDER_REVIEW' | 'RESOLVED_PAYOUT' | 'RESOLVED_REFUND' | 'CANCELLED';

export class DisputeError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status = 400,
  ) {
    super(message);
    this.name = 'DisputeError';
  }
}

export interface DisputableOrder {
  id: string;
  status: string;
  buyerId: string;
  createdAt?: Date;
  borderScannedAt?: Date | null;
  deliveredAt?: Date | null;
}

/** Orders may be disputed until the parcel is delivered. */
export function assertDisputable(order: DisputableOrder, buyerId: string): void {
  if (order.buyerId !== buyerId) {
    throw new DisputeError('FORBIDDEN', 'Only the buyer on this order may open a dispute', 403);
  }

  if (order.status === 'CANCELLED' || order.status === 'REFUNDED') {
    throw new DisputeError('ORDER_CLOSED', `Order ${order.id} is already ${order.status}`, 409);
  }

  if (order.deliveredAt) {
    throw new DisputeError(
      'ORDER_ALREADY_DELIVERED',
      'Disputes must be opened before the parcel is delivered',
      409,
    );
  }
}

/**
 * Whether an order's escrow must stay frozen.
 *
 * Used by the payout path as a second line of defence: even if an order's
 * status were somehow left at PAID_ESCROW, an active dispute blocks release.
 */
export function isEscrowFrozen(disputeStatuses: DisputeStatus[]): boolean {
  return disputeStatuses.some((status) =>
    (DISPUTE_BLOCKING_STATUSES as readonly string[]).includes(status),
  );
}

/**
 * The status an order must move to when a dispute is opened.
 *
 * Freezing is *not* the same as cancelling: the order still exists and its
 * history is intact, it simply cannot be paid out.
 */
export function frozenOrderStatus(): string {
  return FROZEN_ORDER_STATUS;
}
