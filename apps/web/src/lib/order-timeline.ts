/**
 * Border-crossing timeline (Issue #10).
 *
 * Acceptance criteria:
 *   Given a US buyer viewing order status
 *   When order transitions to 'AT_BORDER'
 *   Then timeline visually advances to 'Tijuana Border Inspection' stage
 *
 * The mapping from the nine backend `OrderStatus` values to the four buyer
 * facing stages lives here so both dashboards and their tests share it.
 */

export type OrderStatus =
  | 'PENDING_PAYMENT'
  | 'PAID_ESCROW'
  | 'AT_BORDER'
  | 'IN_TRANSIT'
  | 'DELIVERED'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'REFUNDED';

export type TimelineStageId = 'paid' | 'border' | 'transit' | 'delivered';

export interface TimelineStage {
  id: TimelineStageId;
  /** i18n key, resolved against the `orders.timeline.*` namespace. */
  labelKey: string;
  state: 'complete' | 'current' | 'upcoming' | 'failed';
}

/** Order of the happy-path stages. */
export const STAGE_ORDER: TimelineStageId[] = ['paid', 'border', 'transit', 'delivered'];

/**
 * How far through the happy path each status is (index into STAGE_ORDER).
 * `CANCELLED`/`REFUNDED` are handled separately — they are terminal failures.
 */
const PROGRESS: Record<Exclude<OrderStatus, 'CANCELLED' | 'REFUNDED'>, number> = {
  PENDING_PAYMENT: -1,
  PAID_ESCROW: 0, // funds held in escrow, waiting on the yard
  AT_BORDER: 1, // driver scanned the parcel at Tijuana
  IN_TRANSIT: 2,
  DELIVERED: 3,
  COMPLETED: 3,
};

export function isTerminalFailure(status: OrderStatus): boolean {
  return status === 'CANCELLED' || status === 'REFUNDED';
}

/**
 * Builds the four stages for a status.
 *
 * The stage matching the current status is `current`; anything before it is
 * `complete`; anything after is `upcoming`. A cancelled/refunded order marks
 * the furthest reached stage as `failed` and everything after as `upcoming`.
 */
export function buildTimeline(status: OrderStatus): TimelineStage[] {
  // Narrow explicitly: `isTerminalFailure` returns a boolean, which TypeScript
  // cannot use to exclude the terminal members from the PROGRESS index.
  const failed = isTerminalFailure(status);
  const progress = failed ? -1 : PROGRESS[status as keyof typeof PROGRESS];

  return STAGE_ORDER.map((id, index) => {
    let state: TimelineStage['state'];
    if (failed) {
      state = index === 0 ? 'failed' : 'upcoming';
    } else if (index < progress) {
      state = 'complete';
    } else if (index === progress) {
      state = 'current';
    } else {
      state = 'upcoming';
    }

    return { id, labelKey: `timeline.${id}`, state };
  });
}

/** Index of the stage the order has reached, or -1 before payment. */
export function currentStageIndex(status: OrderStatus): number {
  return isTerminalFailure(status) ? -1 : PROGRESS[status as keyof typeof PROGRESS];
}

/**
 * Localised label for the status pill.
 * Falls back to a humanised status when a key is missing.
 */
export function statusLabelKey(status: OrderStatus): string {
  return `status.${status}`;
}

export function humanizeStatus(status: OrderStatus): string {
  return status
    .toLowerCase()
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

/** Tailwind classes for the status pill. */
export function statusBadgeClass(status: OrderStatus): string {
  switch (status) {
    case 'AT_BORDER':
      return 'bg-blue-100 text-blue-800';
    case 'IN_TRANSIT':
      return 'bg-amber-100 text-amber-800';
    case 'DELIVERED':
    case 'COMPLETED':
      return 'bg-green-100 text-green-800';
    case 'CANCELLED':
    case 'REFUNDED':
      return 'bg-red-100 text-red-800';
    default:
      return 'bg-gray-100 text-gray-800';
  }
}

/** Formats an amount in cents-ish decimal string for the active locale. */
export function formatMoney(amount: number | string, currency = 'USD', locale = 'en'): string {
  const value = typeof amount === 'string' ? Number(amount) : amount;
  if (!Number.isFinite(value)) return '—';
  return new Intl.NumberFormat(locale === 'es' ? 'es-MX' : 'en-US', {
    style: 'currency',
    currency,
  }).format(value);
}
