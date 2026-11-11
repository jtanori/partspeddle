import { describe, expect, it, vi } from 'vitest';

/**
 * Exercises the real middleware function against a minimal NextRequest stand-in.
 *
 * Acceptance (Issue #12): an es-MX browser hitting "/" must be redirected to
 * /es with no intermediate render.
 */

vi.mock('next/server', () => {
  class FakeURL {
    pathname: string;
    search: string;
    constructor(init: string) {
      const url = new URL(init, 'http://localhost');
      this.pathname = url.pathname;
      this.search = url.search;
    }
    clone() {
      const next = new FakeURL('http://localhost');
      next.pathname = this.pathname;
      next.search = this.search;
      return next;
    }
    toString() {
      return `http://localhost${this.pathname}${this.search}`;
    }
  }

  return {
    NextResponse: {
      next: () => ({ type: 'next', status: 200 }),
      redirect: (url: FakeURL, status: number) => ({
        type: 'redirect',
        status,
        url: url.toString(),
        cookies: {
          set: vi.fn(),
        },
      }),
    },
  };
});

import { middleware } from './middleware';

function request(
  pathname: string,
  headers: Record<string, string> = {},
  cookies: Record<string, string> = {},
) {
  const url = new URL(`http://localhost${pathname}`);
  // NextURL exposes clone(); mirror that so the middleware can build redirects.
  const nextUrl = Object.assign(url, {
    clone: () => {
      const copy = new URL(url.toString());
      return copy as unknown as typeof url;
    },
  });
  return {
    nextUrl,
    headers: new Headers(headers),
    cookies: {
      get: (name: string) => (cookies[name] ? { value: cookies[name] } : undefined),
    },
  } as never;
}

describe('locale middleware (acceptance)', () => {
  it('redirects an es-MX browser from / to /es', () => {
    const res = middleware(
      request('/', { 'accept-language': 'es-MX,es;q=0.9,en;q=0.8' }),
    ) as never as {
      type: string;
      status: number;
      url: string;
    };

    expect(res.type).toBe('redirect');
    expect(res.status).toBe(307);
    expect(res.url).toContain('/es');
  });

  it('redirects an en-US browser to /en', () => {
    const res = middleware(request('/', { 'accept-language': 'en-US,en;q=0.9' })) as never as {
      url: string;
    };
    expect(res.url).toContain('/en');
  });
});

describe('locale middleware routing', () => {
  it('does not redirect an already-localised path', () => {
    const res = middleware(request('/es/dashboard/buyer')) as never as { type: string };
    expect(res.type).toBe('next');
  });

  it('localises deep links and keeps the query string', () => {
    const res = middleware(
      request('/dashboard/buyer?page=2', { 'accept-language': 'es-MX' }),
    ) as never as { url: string };
    expect(res.url).toContain('/es/dashboard/buyer');
    expect(res.url).toContain('page=2');
  });

  it('never localises API routes or static assets', () => {
    for (const path of [
      '/api/v1/auth/login',
      '/_next/static/chunk.js',
      '/favicon.ico',
      '/logo.png',
    ]) {
      const res = middleware(request(path, { 'accept-language': 'es-MX' })) as never as {
        type: string;
      };
      expect(res.type, path).toBe('next');
    }
  });

  it('honours an explicit language-switcher cookie over the header', () => {
    const res = middleware(
      request('/', { 'accept-language': 'es-MX' }, { NEXT_LOCALE: 'en' }),
    ) as never as { url: string };
    expect(res.url).toContain('/en');
  });

  it('falls back to English without any language signal', () => {
    const res = middleware(request('/')) as never as { url: string };
    expect(res.url).toContain('/en');
  });

  it('does not treat lookalike paths as localised', () => {
    const res = middleware(request('/english', { 'accept-language': 'es-MX' })) as never as {
      url: string;
    };
    expect(res.url).toContain('/es/english');
  });
});
