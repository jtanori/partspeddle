import { describe, expect, it } from 'vitest';
import { buildSearchEvent, isZeroResult } from './events';
import { buildSearchQuery } from './query';

describe('search events', () => {
  it('acceptance: flags zero-result searches for model training', () => {
    const sanitized = buildSearchQuery({ q: 'defensa Rav4 2017' });
    const event = buildSearchEvent({
      rawQuery: 'defensa Rav4 2017',
      sanitized,
      resultCount: 0,
      locale: 'es',
    });

    expect(isZeroResult(event)).toBe(true);
    expect(event.query).toBe('defensa Rav4 2017');
    expect(event.locale).toBe('es');
    expect(event.canonicalTerms).toContain('Bumper');
    expect(event.detectedYear).toBe(2017);
  });

  it('does not flag searches that returned results', () => {
    const event = buildSearchEvent({
      rawQuery: 'bumper',
      sanitized: buildSearchQuery({ q: 'bumper' }),
      resultCount: 12,
    });
    expect(event.isZeroResult).toBe(false);
    expect(event.resultCount).toBe(12);
  });

  it('records the A/B variant', () => {
    const event = buildSearchEvent({
      rawQuery: 'x',
      sanitized: buildSearchQuery({ q: 'x', variant: 'B' }),
      resultCount: 1,
      variant: 'B',
    });
    expect(event.variant).toBe('B');
  });

  it('truncates unbounded query text', () => {
    const long = 'a'.repeat(1000);
    const event = buildSearchEvent({
      rawQuery: long,
      sanitized: buildSearchQuery({ q: long }),
      resultCount: 0,
    });
    expect(event.query.length).toBe(200);
  });

  it('normalises invalid result counts', () => {
    const sanitized = buildSearchQuery({ q: 'x' });
    expect(
      buildSearchEvent({ rawQuery: 'x', sanitized, resultCount: Number.NaN }).resultCount,
    ).toBe(0);
    expect(buildSearchEvent({ rawQuery: 'x', sanitized, resultCount: -5 }).resultCount).toBe(0);
  });

  it('records session and user ids when present', () => {
    const event = buildSearchEvent({
      rawQuery: 'x',
      sanitized: buildSearchQuery({ q: 'x' }),
      resultCount: 3,
      sessionId: 'sess-1',
      userId: 'user-1',
    });
    expect(event.sessionId).toBe('sess-1');
    expect(event.userId).toBe('user-1');
  });
});
