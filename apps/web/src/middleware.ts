import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { match } from '@formatjs/intl-localematcher';
import Negotiator from 'negotiator';

export const locales = ['en', 'es'] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = 'en';

/** Public paths that must never be locale-prefixed. */
const PUBLIC_FILE = /\.(?:ico|png|jpg|jpeg|gif|svg|webp|css|js|json|txt|xml|woff2?)$/i;

function getLocale(request: NextRequest): Locale {
  const negotiator = new Negotiator({
    headers: {
      'accept-language':
        request.headers.get('accept-language') ?? `${defaultLocale}-US,${defaultLocale};q=0.5`,
    },
  });

  try {
    return match(negotiator.languages(), [...locales], defaultLocale) as Locale;
  } catch {
    // Malformed Accept-Language header — fall back rather than 500.
    return defaultLocale;
  }
}

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Skip API routes, static assets and files with extensions.
  if (pathname.startsWith('/api') || pathname.startsWith('/_next') || PUBLIC_FILE.test(pathname)) {
    return NextResponse.next();
  }

  const pathnameHasLocale = locales.some(
    (locale) => pathname === `/${locale}` || pathname.startsWith(`/${locale}/`),
  );

  if (pathnameHasLocale) return NextResponse.next();

  const locale = getLocale(request);
  request.nextUrl.pathname = `/${locale}${pathname === '/' ? '' : pathname}`;

  return NextResponse.redirect(request.nextUrl);
}

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico).*)'],
};
