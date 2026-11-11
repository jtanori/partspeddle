import { describe, expect, it } from 'vitest';
import {
  DisputeError,
  FROZEN_ORDER_STATUS,
  MAX_TRUST_SCORE,
  MIN_TRUST_SCORE,
  SCORING,
  assessSeller,
  assertDisputable,
  badgeFor,
  calculateTrustScore,
  disputeRate,
  isEscrowFrozen,
  type SellerSignals,
} from '../src/lib/trust';

const signals = (over: Partial<SellerSignals> = {}): SellerSignals => ({
  sellerId: 'yard-1',
  borderScanCount: 0,
  avgDaysToBorder: 0,
  openDisputes: 0,
  refundedDisputes: 0,
  wonDisputes: 0,
  totalOrders: 0,
  ...over,
});

describe('trust scoring', () => {
  it('starts a seller with no history at the base score', () => {
    expect(calculateTrustScore(signals())).toBe(SCORING.baseScore);
    expect(SCORING.baseScore).toBe(500);
  });

  it('rewards every successful border scan', () => {
    expect(calculateTrustScore(signals({ borderScanCount: 1 }))).toBe(510);
    expect(calculateTrustScore(signals({ borderScanCount: 10 }))).toBe(600);
  });

  it('caps the scan bonus so age cannot dominate reliability', () => {
    const capped = calculateTrustScore(signals({ borderScanCount: 1000 }));
    expect(capped).toBe(SCORING.baseScore + SCORING.maxScanBonus);
  });

  it('penalises open disputes heavily', () => {
    expect(calculateTrustScore(signals({ openDisputes: 1 }))).toBe(450);
    expect(calculateTrustScore(signals({ openDisputes: 2 }))).toBe(400);
  });

  it('penalises refunded disputes more than won ones reward', () => {
    expect(calculateTrustScore(signals({ refundedDisputes: 1 }))).toBe(400);
    expect(calculateTrustScore(signals({ wonDisputes: 1 }))).toBe(515);
  });

  it('penalises slow border crossings, bounded', () => {
    expect(calculateTrustScore(signals({ avgDaysToBorder: 9 }))).toBe(490); // 2 late days
    expect(calculateTrustScore(signals({ avgDaysToBorder: 100 }))).toBe(
      SCORING.baseScore - SCORING.maxLatePenalty,
    );
  });

  it('never exceeds the score bounds', () => {
    expect(calculateTrustScore(signals({ borderScanCount: 999, wonDisputes: 999 }))).toBe(
      MAX_TRUST_SCORE,
    );
    expect(calculateTrustScore(signals({ openDisputes: 99, refundedDisputes: 99 }))).toBe(
      MIN_TRUST_SCORE,
    );
  });

  it('ignores negative or non-numeric input safely', () => {
    expect(calculateTrustScore(signals({ borderScanCount: -5 }))).toBe(SCORING.baseScore);
    expect(calculateTrustScore(signals({ avgDaysToBorder: Number.NaN }))).toBe(SCORING.baseScore);
  });
});

describe('verified badge', () => {
  it('requires more than 10 border scans', () => {
    expect(SCORING.verifiedBadgeScanThreshold).toBe(10);
    expect(badgeFor(700, signals({ borderScanCount: 10 }))).toBe('VERIFIED_YARD');
    expect(badgeFor(700, signals({ borderScanCount: 9 }))).toBe('NEW_YARD');
  });

  it('also requires a healthy score', () => {
    expect(badgeFor(500, signals({ borderScanCount: 11 }))).toBe('NEW_YARD');
    expect(badgeFor(600, signals({ borderScanCount: 11 }))).toBe('VERIFIED_YARD');
  });

  it('awards Platinum only for long, reliable history', () => {
    expect(badgeFor(850, signals({ borderScanCount: 50 }))).toBe('PLATINUM_YARD');
    expect(badgeFor(850, signals({ borderScanCount: 49 }))).toBe('VERIFIED_YARD');
  });

  it('marks low scores at risk', () => {
    expect(badgeFor(399, signals())).toBe('AT_RISK');
  });

  it('assessSeller exposes the verification flag', () => {
    const assessment = assessSeller(signals({ borderScanCount: 11 }));
    expect(assessment.score).toBe(610);
    expect(assessment.badge).toBe('VERIFIED_YARD');
    expect(assessment.isVerified).toBe(true);
    expect(assessment.reasons.join(' ')).toContain('11 border scan');
  });
});

describe('dispute rate', () => {
  it('is zero without order history', () => {
    expect(disputeRate(signals())).toBe(0);
  });

  it('counts open and refunded disputes against total orders', () => {
    expect(disputeRate(signals({ totalOrders: 10, openDisputes: 1 }))).toBeCloseTo(0.1);
    expect(
      disputeRate(signals({ totalOrders: 10, openDisputes: 1, refundedDisputes: 1 })),
    ).toBeCloseTo(0.2);
  });

  it('never exceeds 1', () => {
    expect(disputeRate(signals({ totalOrders: 1, openDisputes: 5 }))).toBe(1);
  });
});

describe('dispute freeze (acceptance)', () => {
  it('acceptance: opening a dispute freezes the order before payout', () => {
    // The freeze must be a real state, not CANCELLED — cancelling destroys the
    // order's history and would make a later refund impossible to audit.
    expect(FROZEN_ORDER_STATUS).toBe('DISPUTED');
    expect(isEscrowFrozen(['OPEN'])).toBe(true);
    expect(isEscrowFrozen(['UNDER_REVIEW'])).toBe(true);
  });

  it('keeps escrow frozen after a refund is granted', () => {
    expect(isEscrowFrozen(['RESOLVED_REFUND'])).toBe(true);
  });

  it('releases escrow when the dispute resolves in the seller favour', () => {
    expect(isEscrowFrozen(['RESOLVED_PAYOUT'])).toBe(false);
    expect(isEscrowFrozen(['CANCELLED'])).toBe(false);
    expect(isEscrowFrozen([])).toBe(false);
  });
});

describe('dispute eligibility', () => {
  const order = (over = {}) => ({
    id: 'order-1',
    status: 'PAID_ESCROW',
    buyerId: 'buyer-1',
    borderScannedAt: null,
    deliveredAt: null,
    ...over,
  });

  it('allows the buyer to dispute an undelivered order', () => {
    expect(() => assertDisputable(order(), 'buyer-1')).not.toThrow();
  });

  it('rejects a dispute filed by someone who is not the buyer', () => {
    expect(() => assertDisputable(order(), 'attacker')).toThrow(
      expect.objectContaining({ code: 'FORBIDDEN', status: 403 }) as never,
    );
  });

  it('rejects disputes after delivery', () => {
    expect(() => assertDisputable(order({ deliveredAt: new Date() }), 'buyer-1')).toThrow(
      expect.objectContaining({ code: 'ORDER_ALREADY_DELIVERED', status: 409 }) as never,
    );
  });

  it('rejects disputes on closed orders', () => {
    for (const status of ['CANCELLED', 'REFUNDED']) {
      expect(() => assertDisputable(order({ status }), 'buyer-1')).toThrow(
        expect.objectContaining({ code: 'ORDER_CLOSED' }) as never,
      );
    }
  });

  it('allows a dispute while the parcel is at the border', () => {
    expect(() =>
      assertDisputable(order({ status: 'AT_BORDER', borderScannedAt: new Date() }), 'buyer-1'),
    ).not.toThrow();
  });

  it('uses a typed error with an HTTP status', () => {
    try {
      assertDisputable(order({ deliveredAt: new Date() }), 'buyer-1');
      throw new Error('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(DisputeError);
      expect((err as DisputeError).status).toBe(409);
    }
  });
});
