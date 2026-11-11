/**
 * Accept-Language negotiation for the locale middleware (Issue #12).
 *
 * Acceptance criteria:
 *   Given a user visiting partspeddle.com with browser set to Spanish (es-MX)
 *   When navigating to root route
 *   Then middleware redirects seamlessly to /es/
 *
 * Kept dependency-free and pure so it can be tested without a Next.js runtime,
 * and so the middleware never has to parse headers itself.
 */

export const LOCALES = ['en', 'es'] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = 'en';

/** Cookie used to remember an explicit choice, overriding the browser header. */
export const LOCALE_COOKIE = 'NEXT_LOCALE';

export interface WeightedLanguage {
  tag: string;
  quality: number;
}

/**
 * Parses an `Accept-Language` header into weighted tags, sorted by quality.
 *
 * Tolerates the malformed headers real browsers and bots send: missing
 * qualities, `q=0`, wildcards, extra whitespace and duplicate tags.
 */
export function parseAcceptLanguage(header: string | null | undefined): WeightedLanguage[] {
  if (!header) return [];

  const entries: WeightedLanguage[] = [];
  const seen = new Set<string>();

  for (const part of header.split(',')) {
    const [rawTag, ...params] = part.trim().split(';');
    const tag = rawTag?.trim().toLowerCase();
    if (!tag || tag === '*') continue;

    let quality = 1;
    for (const param of params) {
      const [key, value] = param.trim().split('=');
      if (key?.trim().toLowerCase() === 'q') {
        const parsed = Number(value);
        quality = Number.isFinite(parsed) ? Math.min(1, Math.max(0, parsed)) : 0;
      }
    }

    // q=0 means "explicitly not acceptable".
    if (quality <= 0) continue;
    if (seen.has(tag)) continue;
    seen.add(tag);

    entries.push({ tag, quality });
  }

  // Stable sort by descending quality, preserving header order for ties.
  return entries.sort((a, b) => b.quality - a.quality);
}

/** Maps a BCP-47 tag onto a supported locale by its primary subtag. */
export function toSupportedLocale(tag: string): Locale | null {
  const primary = tag.split('-')[0]?.toLowerCase();
  return (LOCALES as readonly string[]).includes(primary ?? '') ? (primary as Locale) : null;
}

/**
 * Chooses the best supported locale for a request.
 *
 * Precedence: explicit cookie choice > Accept-Language > default.
 */
export function negotiateLocale(input: {
  acceptLanguage?: string | null;
  cookie?: string | null;
  defaultLocale?: Locale;
}): Locale {
  const { acceptLanguage, cookie, defaultLocale = DEFAULT_LOCALE } = input;

  const fromCookie = cookie ? toSupportedLocale(cookie) : null;
  if (fromCookie) return fromCookie;

  for (const { tag } of parseAcceptLanguage(acceptLanguage)) {
    const supported = toSupportedLocale(tag);
    if (supported) return supported;
  }

  return defaultLocale;
}

/**
 * Whether a pathname already carries a locale prefix.
 * `/es`, `/es/...` are localised; `/espanol` is not.
 */
export function hasLocalePrefix(pathname: string): boolean {
  return LOCALES.some((locale) => pathname === `/${locale}` || pathname.startsWith(`/${locale}/`));
}

/** Extracts the locale from a pathname, or null. */
export function localeFromPathname(pathname: string): Locale | null {
  const match = /^\/([a-z]{2})(?:\/|$)/i.exec(pathname);
  if (!match) return null;
  return toSupportedLocale(match[1]);
}

/**
 * Builds the redirect target for an unlocalised path.
 *
 * Root becomes `/es` (not `/es/`); deeper paths keep their structure so links
 * and query strings survive the redirect.
 */
export function localizePath(pathname: string, locale: Locale, search = ''): string {
  const clean = pathname === '/' ? '' : pathname;
  return `/${locale}${clean}${search}`;
}
