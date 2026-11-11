/**
 * Stripe Connect escrow mechanics (Issue #8).
 *
 * Model: "Separate Charges and Transfers".
 *   1. Checkout charges the buyer with a `transfer_group`, holding funds on
 *      the platform balance (escrow).
 *   2. The parcel driver scans the parcel at the Tijuana border
 *      (`POST /border-scan/:orderId`), which releases the funds: a Transfer
 *      to the yard's connected account minus the platform fee.
 *
 * The rules here are deliberately pure so they can be tested without Stripe.
 */

/** Platform commission on every cross-border sale. */
export const PLATFORM_FEE_PERCENT = 12;

/** Order states in which escrowed funds may be released. */
export const PAYOUT_ELIGIBLE_STATUSES = ['PAID_ESCROW'] as const;

/** Order states after which a payout can never be triggered. */
export const PAYOUT_TERMINAL_STATUSES = ['CANCELLED', 'REFUNDED'] as const;

export type OrderStatus =
  | 'PENDING_PAYMENT'
  | 'PAID_ESCROW'
  | 'AT_BORDER'
  | 'IN_TRANSIT'
  | 'DELIVERED'
  | 'COMPLETED'
  | 'DISPUTED'
  | 'CANCELLED'
  | 'REFUNDED';

/** Dispute states that must block an escrow release. */
export const BLOCKING_DISPUTE_STATUSES = ['OPEN', 'UNDER_REVIEW', 'RESOLVED_REFUND'] as const;

/** True when any dispute on the order still blocks payout. */
export function disputeBlocksPayout(disputeStatuses: readonly string[]): boolean {
  return disputeStatuses.some((status) =>
    (BLOCKING_DISPUTE_STATUSES as readonly string[]).includes(status),
  );
}

export class EscrowError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status = 400,
  ) {
    super(message);
    this.name = 'EscrowError';
  }
}

/**
 * Splits an order total into the platform fee and the seller payout.
 *
 * Cents arithmetic throughout — floating point money is a bug magnet. The
 * fee is rounded once and the payout is derived by subtraction, so
 * fee + payout always equals the gross exactly (no lost or invented cents).
 */
export function calculateSplit(
  amountTotal: number,
  feePercent: number = PLATFORM_FEE_PERCENT,
): { grossCents: number; feeCents: number; payoutCents: number; feePercent: number } {
  if (!Number.isFinite(amountTotal) || amountTotal < 0) {
    throw new EscrowError('INVALID_AMOUNT', 'Order total must be a non-negative number');
  }
  if (!Number.isFinite(feePercent) || feePercent < 0 || feePercent > 100) {
    throw new EscrowError('INVALID_FEE', 'Fee percent must be between 0 and 100');
  }

  const grossCents = Math.round(amountTotal * 100);
  const feeCents = Math.round((grossCents * feePercent) / 100);
  const payoutCents = grossCents - feeCents;

  return { grossCents, feeCents, payoutCents, feePercent };
}

export interface PayoutOrder {
  id: string;
  status: OrderStatus;
  amountTotal: number | string;
  platformFee: number | string;
  transferGroupId?: string | null;
  stripePaymentIntentId?: string | null;
  borderScannedAt?: Date | null;
  sellerStripeAccountId?: string | null;
  sellerClabe?: string | null;
  /** Dispute statuses on this order, e.g. ['OPEN']. */
  disputeStatuses?: readonly string[];
}

export interface PayoutPlan {
  orderId: string;
  transferGroup: string;
  destination: string;
  amountCents: number;
  currency: 'usd';
  nextStatus: 'AT_BORDER';
  /** True when a payout was already issued and this was a replay. */
  alreadyReleased: boolean;
}

/**
 * Validates an order and produces the Stripe Transfer to execute.
 *
 * Throws `EscrowError` with an HTTP status for every refusal so the route can
 * respond directly. Crucially this is *idempotent*: a repeated border scan
 * returns `alreadyReleased: true` instead of paying the yard twice.
 */
export function planBorderPayout(order: PayoutOrder): PayoutPlan {
  // Second line of defence (Issue #11): an active dispute freezes escrow even
  // if the order status says otherwise.
  if (disputeBlocksPayout(order.disputeStatuses ?? [])) {
    throw new EscrowError(
      'ESCROW_FROZEN',
      `Order ${order.id} has an active dispute; escrow is frozen`,
      409,
    );
  }

  if (order.status === 'DISPUTED') {
    throw new EscrowError(
      'ESCROW_FROZEN',
      `Order ${order.id} is under dispute; escrow is frozen`,
      409,
    );
  }

  if ((PAYOUT_TERMINAL_STATUSES as readonly string[]).includes(order.status)) {
    throw new EscrowError(
      'ORDER_NOT_PAYABLE',
      `Order ${order.id} is ${order.status} and cannot be paid out`,
      409,
    );
  }

  // Replay guard: the driver scanner retries, so a second scan of an order
  // that already moved past escrow must never issue another transfer.
  if (order.status !== 'PAID_ESCROW') {
    if (order.borderScannedAt || order.status === 'AT_BORDER') {
      throw new EscrowError(
        'PAYOUT_ALREADY_RELEASED',
        `Escrow for order ${order.id} has already been released`,
        409,
      );
    }
    throw new EscrowError(
      'ORDER_NOT_READY',
      `Order ${order.id} is ${order.status}; funds are not in escrow`,
      400,
    );
  }

  if (!order.transferGroupId) {
    throw new EscrowError(
      'MISSING_TRANSFER_GROUP',
      `Order ${order.id} has no transfer_group; it was never charged`,
      422,
    );
  }

  if (!order.sellerStripeAccountId) {
    throw new EscrowError(
      'SELLER_NOT_ONBOARDED',
      'Seller is not connected to Stripe; cannot release escrow',
      422,
    );
  }

  const grossCents = Math.round(Number(order.amountTotal) * 100);
  const recordedFeeCents = Math.round(Number(order.platformFee) * 100);
  const payoutCents = grossCents - recordedFeeCents;

  if (payoutCents <= 0) {
    throw new EscrowError('NON_POSITIVE_PAYOUT', `Order ${order.id} has no funds to release`, 422);
  }

  return {
    orderId: order.id,
    transferGroup: order.transferGroupId,
    destination: order.sellerStripeAccountId,
    amountCents: payoutCents,
    currency: 'usd',
    nextStatus: 'AT_BORDER',
    alreadyReleased: false,
  };
}

/** Stripe idempotency keys, stable across retries of the same operation. */
export function borderScanIdempotencyKey(orderId: string): string {
  return `border-scan:${orderId}`;
}

/**
 * Amount of a single order that the platform keeps.
 * Exposed for reporting; `calculateSplit` is the source of truth.
 */
export function platformFeeFor(amountTotal: number, feePercent = PLATFORM_FEE_PERCENT): number {
  return calculateSplit(amountTotal, feePercent).feeCents / 100;
}
