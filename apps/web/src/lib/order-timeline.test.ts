import { describe, expect, it } from 'vitest';
import {
  STAGE_ORDER,
  buildTimeline,
  currentStageIndex,
  formatMoney,
  humanizeStatus,
  isTerminalFailure,
  statusBadgeClass,
  statusLabelKey,
  type OrderStatus,
} from './order-timeline';

/**
 * Issue #10 acceptance criteria:
 *   Given a US buyer viewing order status
 *   When order transitions to 'AT_BORDER'
 *   Then timeline visually advances to 'Tijuana Border Inspection' stage
 */
describe('border timeline (acceptance)', () => {
  it('advances the border stage to current when status becomes AT_BORDER', () => {
    const timeline = buildTimeline('AT_BORDER');
    const border = timeline.find((s) => s.id === 'border')!;

    expect(border.state).toBe('current');
    expect(border.labelKey).toBe('timeline.border');
    // The stage before it is done, the ones after are not.
    expect(timeline.find((s) => s.id === 'paid')!.state).toBe('complete');
    expect(timeline.find((s) => s.id === 'transit')!.state).toBe('upcoming');
    expect(timeline.find((s) => s.id === 'delivered')!.state).toBe('upcoming');
  });

  it('shows escrow as paid but awaiting the border', () => {
    const timeline = buildTimeline('PAID_ESCROW');
    expect(timeline.find((s) => s.id === 'paid')!.state).toBe('current');
    expect(timeline.find((s) => s.id === 'border')!.state).toBe('upcoming');
  });

  it('keeps the border stage complete once the parcel is in transit', () => {
    const timeline = buildTimeline('IN_TRANSIT');
    expect(timeline.find((s) => s.id === 'border')!.state).toBe('complete');
    expect(timeline.find((s) => s.id === 'transit')!.state).toBe('current');
  });

  it('marks everything complete when delivered or completed', () => {
    for (const status of ['DELIVERED', 'COMPLETED'] as OrderStatus[]) {
      const timeline = buildTimeline(status);
      expect(timeline.every((s) => s.state !== 'upcoming')).toBe(true);
      expect(timeline.find((s) => s.id === 'delivered')!.state).toBe('current');
    }
  });

  it('shows nothing reached while payment is pending', () => {
    const timeline = buildTimeline('PENDING_PAYMENT');
    expect(timeline.every((s) => s.state === 'upcoming')).toBe(true);
    expect(currentStageIndex('PENDING_PAYMENT')).toBe(-1);
  });
});

describe('timeline structure', () => {
  it('always renders the four stages in order', () => {
    expect(STAGE_ORDER).toEqual(['paid', 'border', 'transit', 'delivered']);
    for (const status of [
      'PENDING_PAYMENT',
      'PAID_ESCROW',
      'AT_BORDER',
      'IN_TRANSIT',
      'DELIVERED',
      'COMPLETED',
      'CANCELLED',
      'REFUNDED',
    ] as OrderStatus[]) {
      const timeline = buildTimeline(status);
      expect(timeline.map((s) => s.id)).toEqual(STAGE_ORDER);
    }
  });

  it('every stage carries an i18n key', () => {
    for (const stage of buildTimeline('AT_BORDER')) {
      expect(stage.labelKey).toMatch(/^timeline\./);
    }
  });

  it('marks cancelled/refunded orders as failed, not complete', () => {
    for (const status of ['CANCELLED', 'REFUNDED'] as OrderStatus[]) {
      expect(isTerminalFailure(status)).toBe(true);
      const timeline = buildTimeline(status);
      expect(timeline.some((s) => s.state === 'failed')).toBe(true);
      expect(timeline.some((s) => s.state === 'current')).toBe(false);
      expect(currentStageIndex(status)).toBe(-1);
    }
  });

  it('treats non-terminal statuses as normal', () => {
    for (const status of ['PAID_ESCROW', 'AT_BORDER', 'IN_TRANSIT'] as OrderStatus[]) {
      expect(isTerminalFailure(status)).toBe(false);
    }
  });
});

describe('presentation helpers', () => {
  it('maps statuses to i18n keys', () => {
    expect(statusLabelKey('AT_BORDER')).toBe('status.AT_BORDER');
  });

  it('humanises unknown/untranslated statuses', () => {
    expect(humanizeStatus('AT_BORDER')).toBe('At Border');
    expect(humanizeStatus('PAID_ESCROW')).toBe('Paid Escrow');
  });

  it('gives the border status a distinct badge colour', () => {
    expect(statusBadgeClass('AT_BORDER')).toContain('blue');
    expect(statusBadgeClass('DELIVERED')).toContain('green');
    expect(statusBadgeClass('CANCELLED')).toContain('red');
  });

  it('formats money per locale', () => {
    expect(formatMoney(250, 'USD', 'en')).toBe('$250.00');
    expect(formatMoney('1234.5', 'USD', 'es')).toContain('1,234.50');
  });

  it('renders a placeholder for invalid amounts', () => {
    expect(formatMoney('abc')).toBe('—');
    expect(formatMoney(Number.NaN)).toBe('—');
  });
});
