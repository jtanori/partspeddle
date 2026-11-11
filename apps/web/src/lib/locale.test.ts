import { describe, expect, it } from 'vitest';
import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE,
  LOCALES,
  hasLocalePrefix,
  localeFromPathname,
  localizePath,
  negotiateLocale,
  parseAcceptLanguage,
  toSupportedLocale,
} from './locale';

/**
 * Issue #12 acceptance criteria:
 *   Given a browser set to Spanish (es-MX)
 *   When navigating to root
 *   Then middleware redirects to /es/
 */
describe('i18n auto-detection (acceptance)', () => {
  it('sends an es-MX browser to /es', () => {
    const locale = negotiateLocale({ acceptLanguage: 'es-MX,es;q=0.9,en;q=0.8' });
    expect(locale).toBe('es');
    expect(localizePath('/', locale)).toBe('/es');
  });

  it('sends an en-US browser to /en', () => {
    expect(negotiateLocale({ acceptLanguage: 'en-US,en;q=0.9' })).toBe('en');
    expect(localizePath('/', 'en')).toBe('/en');
  });

  it('falls back to English for unknown languages', () => {
    expect(negotiateLocale({ acceptLanguage: 'fr-FR,fr;q=0.9' })).toBe(DEFAULT_LOCALE);
    expect(negotiateLocale({ acceptLanguage: null })).toBe(DEFAULT_LOCALE);
    expect(negotiateLocale({})).toBe(DEFAULT_LOCALE);
  });

  it('preserves the rest of the path', () => {
    expect(localizePath('/dashboard/buyer', 'es')).toBe('/es/dashboard/buyer');
    expect(localizePath('/dashboard/buyer', 'es', '?page=2')).toBe('/es/dashboard/buyer?page=2');
  });
});

describe('Accept-Language parsing', () => {
  it('orders tags by quality', () => {
    const parsed = parseAcceptLanguage('fr;q=0.2,es-MX;q=0.9,en;q=0.5');
    expect(parsed.map((p) => p.tag)).toEqual(['es-mx', 'en', 'fr']);
  });

  it('defaults missing quality to 1', () => {
    expect(parseAcceptLanguage('es')[0]).toEqual({ tag: 'es', quality: 1 });
  });

  it('drops q=0 entries (explicitly unacceptable)', () => {
    const parsed = parseAcceptLanguage('es;q=0, en;q=0.8');
    expect(parsed.map((p) => p.tag)).toEqual(['en']);
  });

  it('skips wildcards and empties', () => {
    expect(parseAcceptLanguage('*')).toEqual([]);
    expect(parseAcceptLanguage(',,')).toEqual([]);
    expect(parseAcceptLanguage('')).toEqual([]);
  });

  it('tolerates malformed qualities without throwing', () => {
    expect(parseAcceptLanguage('es;q=abc').map((p) => p.tag)).toEqual([]);
    expect(parseAcceptLanguage('es;q=5')[0].quality).toBe(1);
  });

  it('deduplicates repeated tags', () => {
    expect(parseAcceptLanguage('es,es-MX,es').map((p) => p.tag)).toEqual(['es', 'es-mx']);
  });

  it('respects quality order even when the lower-quality tag is supported first', () => {
    expect(negotiateLocale({ acceptLanguage: 'en;q=0.3,es;q=0.9' })).toBe('es');
  });
});

describe('locale mapping', () => {
  it('maps regional variants to their primary locale', () => {
    expect(toSupportedLocale('es-MX')).toBe('es');
    expect(toSupportedLocale('ES-mx')).toBe('es');
    expect(toSupportedLocale('en-CA')).toBe('en');
  });

  it('rejects unsupported languages', () => {
    expect(toSupportedLocale('fr')).toBeNull();
    expect(toSupportedLocale('de-DE')).toBeNull();
  });

  it('exposes exactly the supported locales', () => {
    expect(LOCALES).toEqual(['en', 'es']);
  });
});

describe('cookie preference', () => {
  it('overrides the browser header when the user chose explicitly', () => {
    expect(negotiateLocale({ acceptLanguage: 'es-MX', cookie: 'en' })).toBe('en');
    expect(negotiateLocale({ acceptLanguage: 'en-US', cookie: 'es' })).toBe('es');
  });

  it('ignores an unsupported cookie value', () => {
    expect(negotiateLocale({ acceptLanguage: 'es-MX', cookie: 'fr' })).toBe('es');
  });

  it('names the cookie consistently', () => {
    expect(LOCALE_COOKIE).toBe('NEXT_LOCALE');
  });
});

describe('path helpers', () => {
  it('detects locale prefixes without matching lookalike paths', () => {
    expect(hasLocalePrefix('/es')).toBe(true);
    expect(hasLocalePrefix('/es/dashboard')).toBe(true);
    expect(hasLocalePrefix('/en')).toBe(true);
    expect(hasLocalePrefix('/english')).toBe(false);
    expect(hasLocalePrefix('/')).toBe(false);
    expect(hasLocalePrefix('/dashboard')).toBe(false);
  });

  it('extracts the locale from a pathname', () => {
    expect(localeFromPathname('/es/dashboard')).toBe('es');
    expect(localeFromPathname('/en')).toBe('en');
    expect(localeFromPathname('/fr/x')).toBeNull();
    expect(localeFromPathname('/dashboard')).toBeNull();
  });
});
