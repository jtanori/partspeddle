import { describe, expect, it } from 'vitest';
import {
  EscrowError,
  PLATFORM_FEE_PERCENT,
  borderScanIdempotencyKey,
  calculateSplit,
  planBorderPayout,
  platformFeeFor,
  disputeBlocksPayout,
  type PayoutOrder,
} from '../src/lib/escrow';

/**
 * Issue #8 acceptance criteria:
 *   Given a buyer completing checkout
 *   When payment succeeds
 *   Then funds are held in escrow
 *   And money is transferred to the Tijuana yard's MXN bank account ONLY
 *       after the border-scan trigger
 */
describe('platform fee split', () => {
  it('takes 12% by default', () => {
    expect(PLATFORM_FEE_PERCENT).toBe(12);

    const split = calculateSplit(250);
    expect(split.grossCents).toBe(25_000);
    expect(split.feeCents).toBe(3_000); // $30.00
    expect(split.payoutCents).toBe(22_000); // $220.00
  });

  it('always conserves cents: fee + payout === gross', () => {
    for (const amount of [0.01, 0.07, 33.33, 99.99, 250, 1234.56, 999999.99]) {
      const { grossCents, feeCents, payoutCents } = calculateSplit(amount);
      expect(feeCents + payoutCents).toBe(grossCents);
    }
  });

  it('rounds the fee once rather than accumulating float error', () => {
    // 12% of $0.29 is 3.48 cents -> 3 cents, payout keeps the remainder.
    const split = calculateSplit(0.29);
    expect(split.feeCents).toBe(3);
    expect(split.payoutCents).toBe(26);
  });

  it('honours a per-seller fee override', () => {
    expect(calculateSplit(100, 5).feeCents).toBe(500);
    expect(calculateSplit(100, 0).feeCents).toBe(0);
  });

  it('rejects invalid amounts and fee percentages', () => {
    expect(() => calculateSplit(-1)).toThrow(EscrowError);
    expect(() => calculateSplit(Number.NaN)).toThrow(EscrowError);
    expect(() => calculateSplit(100, -1)).toThrow(EscrowError);
    expect(() => calculateSplit(100, 101)).toThrow(EscrowError);
  });

  it('exposes the fee in dollars for reporting', () => {
    expect(platformFeeFor(250)).toBe(30);
  });
});

describe('border-scan payout planning', () => {
  const baseOrder = (over: Partial<PayoutOrder> = {}): PayoutOrder => ({
    id: 'order-1',
    status: 'PAID_ESCROW',
    amountTotal: '250.00',
    platformFee: '30.00',
    transferGroupId: 'group_abc',
    stripePaymentIntentId: 'pi_123',
    borderScannedAt: null,
    sellerStripeAccountId: 'acct_yard_1',
    sellerClabe: '012180001234567897',
    ...over,
  });

  it('acceptance: releases escrow on border scan', () => {
    const plan = planBorderPayout(baseOrder());

    expect(plan.amountCents).toBe(22_000); // $250 - $30
    expect(plan.destination).toBe('acct_yard_1');
    expect(plan.transferGroup).toBe('group_abc');
    expect(plan.nextStatus).toBe('AT_BORDER');
    expect(plan.alreadyReleased).toBe(false);
  });

  it('acceptance: refuses to pay while funds are not in escrow', () => {
    expect(() => planBorderPayout(baseOrder({ status: 'PENDING_PAYMENT' }))).toThrow(
      expect.objectContaining({ code: 'ORDER_NOT_READY', status: 400 }) as never,
    );
  });

  it('is idempotent — a repeated scan never pays twice', () => {
    // The driver scanner retries; the second call must be refused.
    expect(() =>
      planBorderPayout(baseOrder({ status: 'AT_BORDER', borderScannedAt: new Date() })),
    ).toThrow(expect.objectContaining({ code: 'PAYOUT_ALREADY_RELEASED', status: 409 }) as never);

    expect(() =>
      planBorderPayout(baseOrder({ status: 'PENDING_PAYMENT', borderScannedAt: new Date() })),
    ).toThrowError(/already been released/);
  });

  it('refuses cancelled and refunded orders', () => {
    for (const status of ['CANCELLED', 'REFUNDED'] as const) {
      expect(() => planBorderPayout(baseOrder({ status }))).toThrow(
        expect.objectContaining({ code: 'ORDER_NOT_PAYABLE', status: 409 }) as never,
      );
    }
  });

  it('refuses when the seller has no Stripe Connect account', () => {
    expect(() => planBorderPayout(baseOrder({ sellerStripeAccountId: null }))).toThrow(
      expect.objectContaining({ code: 'SELLER_NOT_ONBOARDED', status: 422 }) as never,
    );
  });

  it('refuses when the charge never recorded a transfer group', () => {
    expect(() => planBorderPayout(baseOrder({ transferGroupId: null }))).toThrow(
      expect.objectContaining({ code: 'MISSING_TRANSFER_GROUP', status: 422 }) as never,
    );
  });

  it('refuses orders where the fee consumes the whole total', () => {
    expect(() =>
      planBorderPayout(baseOrder({ amountTotal: '30.00', platformFee: '30.00' })),
    ).toThrow(expect.objectContaining({ code: 'NON_POSITIVE_PAYOUT' }) as never);
  });

  it('subtracts from the recorded fee, not a recomputed one', () => {
    // A seller with a negotiated 5% rate: the stored fee is authoritative.
    const plan = planBorderPayout(baseOrder({ amountTotal: '100.00', platformFee: '5.00' }));
    expect(plan.amountCents).toBe(9_500);
  });

  it('builds a stable idempotency key per order', () => {
    expect(borderScanIdempotencyKey('order-1')).toBe('border-scan:order-1');
    expect(borderScanIdempotencyKey('order-1')).toBe(borderScanIdempotencyKey('order-1'));
    expect(borderScanIdempotencyKey('order-1')).not.toBe(borderScanIdempotencyKey('order-2'));
  });
});

/**
 * Issue #11: an open dispute must freeze escrow and block the border payout.
 */
describe('dispute freeze blocks payout', () => {
  const frozenOrder = (over = {}) => ({
    id: 'order-9',
    status: 'PAID_ESCROW' as const,
    amountTotal: '250.00',
    platformFee: '30.00',
    transferGroupId: 'group_x',
    sellerStripeAccountId: 'acct_yard',
    disputeStatuses: [] as string[],
    ...over,
  });

  it('refuses payout while a dispute is OPEN', () => {
    expect(() => planBorderPayout(frozenOrder({ disputeStatuses: ['OPEN'] }))).toThrow(
      expect.objectContaining({ code: 'ESCROW_FROZEN', status: 409 }) as never,
    );
  });

  it('refuses payout while a dispute is UNDER_REVIEW', () => {
    expect(() => planBorderPayout(frozenOrder({ disputeStatuses: ['UNDER_REVIEW'] }))).toThrow(
      expect.objectContaining({ code: 'ESCROW_FROZEN' }) as never,
    );
  });

  it('refuses payout after a refund was granted', () => {
    expect(() => planBorderPayout(frozenOrder({ disputeStatuses: ['RESOLVED_REFUND'] }))).toThrow(
      expect.objectContaining({ code: 'ESCROW_FROZEN' }) as never,
    );
  });

  it('refuses payout when the order status is DISPUTED', () => {
    expect(() => planBorderPayout(frozenOrder({ status: 'DISPUTED' as never }))).toThrow(
      expect.objectContaining({ code: 'ESCROW_FROZEN' }) as never,
    );
  });

  it('allows payout once the dispute resolves in the seller favour', () => {
    const plan = planBorderPayout(frozenOrder({ disputeStatuses: ['RESOLVED_PAYOUT'] }));
    expect(plan.amountCents).toBe(22_000);
  });

  it('allows payout when there is no dispute at all', () => {
    expect(() => planBorderPayout(frozenOrder())).not.toThrow();
  });

  it('exposes the blocking status list', () => {
    expect(disputeBlocksPayout(['OPEN'])).toBe(true);
    expect(disputeBlocksPayout(['RESOLVED_PAYOUT'])).toBe(false);
    expect(disputeBlocksPayout([])).toBe(false);
  });
});
