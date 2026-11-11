import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { LOCALE_COOKIE, hasLocalePrefix, localizePath, negotiateLocale } from './lib/locale';

/**
 * Locale routing (Issue #12).
 *
 * Redirects unlocalised requests to the visitor's best locale. All negotiation
 * lives in `lib/locale.ts` so it is unit-tested; this file only does routing.
 *
 * A redirect (rather than a rewrite) is used deliberately: the URL the user
 * sees must carry `/es` or `/en` so shared links, analytics and the `lang`
 * attribute all agree. It is a 307 so the method and body survive.
 */

/** Static assets and API routes are never localised. */
const PUBLIC_PATH = /^\/(?:api|_next|_vercel|favicon\.ico|robots\.txt|sitemap\.xml)/;
const FILE_EXTENSION = /\.[a-zA-Z0-9]+$/;

export function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  if (PUBLIC_PATH.test(pathname) || FILE_EXTENSION.test(pathname)) {
    return NextResponse.next();
  }

  if (hasLocalePrefix(pathname)) {
    // Remember an explicit choice made by clicking a language switcher.
    return NextResponse.next();
  }

  const locale = negotiateLocale({
    acceptLanguage: request.headers.get('accept-language'),
    cookie: request.cookies.get(LOCALE_COOKIE)?.value,
  });

  const url = request.nextUrl.clone();
  url.pathname = localizePath(pathname, locale, '');
  url.search = search;

  const response = NextResponse.redirect(url, 307);
  // Set the cookie so a later visit is instant and consistent, even if the
  // browser's language preference changes between sessions.
  response.cookies.set(LOCALE_COOKIE, locale, {
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
    sameSite: 'lax',
  });

  return response;
}

export const config = {
  // Everything except Next internals, the API surface and static files.
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico).*)'],
};
