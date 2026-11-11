import { describe, expect, it } from 'vitest';
import en from '../i18n/messages/en.json';
import es from '../i18n/messages/es.json';

/** Flattens a nested message object into dotted keys. */
function flatten(obj: Record<string, unknown>, prefix = ''): string[] {
  return Object.entries(obj).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return value !== null && typeof value === 'object'
      ? flatten(value as Record<string, unknown>, path)
      : [path];
  });
}

describe('i18n message parity (Issue #10)', () => {
  it('EN and ES expose exactly the same keys', () => {
    const enKeys = flatten(en as Record<string, unknown>).sort();
    const esKeys = flatten(es as Record<string, unknown>).sort();
    expect(esKeys).toEqual(enKeys);
  });

  it('has no empty translations', () => {
    for (const [locale, messages] of [
      ['en', en],
      ['es', es],
    ] as const) {
      for (const key of flatten(messages as Record<string, unknown>)) {
        const value = key.split('.').reduce<any>((acc, part) => acc?.[part], messages as any);
        expect(typeof value, `${locale}.${key}`).toBe('string');
        expect(String(value).trim().length, `${locale}.${key} is empty`).toBeGreaterThan(0);
      }
    }
  });

  it('covers every order status and timeline stage', () => {
    const required = [
      'timeline.paid',
      'timeline.border',
      'timeline.transit',
      'timeline.delivered',
      'status.PENDING_PAYMENT',
      'status.PAID_ESCROW',
      'status.AT_BORDER',
      'status.IN_TRANSIT',
      'status.DELIVERED',
      'status.COMPLETED',
      'status.CANCELLED',
      'status.REFUNDED',
    ];
    for (const locale of [en, es]) {
      const keys = flatten(locale as Record<string, unknown>);
      for (const key of required) {
        expect(keys, `missing ${key}`).toContain(key);
      }
    }
  });

  it('uses distinct Spanish translations, not English copies', () => {
    expect(es.timeline.border).not.toBe(en.timeline.border);
    expect(es.dashboard.buyer_title).not.toBe(en.dashboard.buyer_title);
    expect(es.timeline.border).toContain('Frontera');
  });
});
