import { describe, expect, it, vi } from 'vitest';
import { CensorClient } from '../src/censor-client';
import { REDACTED_INFO, REDACTED_PHONE } from '@partspeddle/chat/censor';

/** A fetch double standing in for the Rust engine on :5003. */
function fakeFetch(body: unknown, init: { ok?: boolean; status?: number } = {}) {
  return vi.fn(
    async () =>
      new Response(JSON.stringify(body), {
        status: init.status ?? (init.ok === false ? 500 : 200),
      }),
  ) as unknown as typeof fetch;
}

describe('CensorClient', () => {
  it('uses the engine response when it censors', async () => {
    const fetchImpl = fakeFetch({
      sanitized_text: 'llama a mi celular [PHONE REDACTED]',
      is_censored: true,
      matches: [{ category: 'phone', matched: '664-123-4567' }],
    });

    const client = new CensorClient({ fetchImpl, baseUrl: 'http://censor:5003' });
    const result = await client.censor('llama a mi celular 664-123-4567');

    expect(result.sanitizedText).toBe('llama a mi celular [PHONE REDACTED]');
    expect(result.isCensored).toBe(true);
    expect(result.matches[0].matched).toBe('664-123-4567');
  });

  it('posts to the engine /check endpoint', async () => {
    const fetchImpl = fakeFetch({ sanitized_text: 'ok', is_censored: false });
    const client = new CensorClient({ fetchImpl, baseUrl: 'http://censor:5003/' });

    await client.censor('hola');

    const [url, init] = (fetchImpl as unknown as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(url).toBe('http://censor:5003/check');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ text: 'hola' });
  });

  it('falls back to local rules when the engine is unreachable', async () => {
    const onFallback = vi.fn();
    const fetchImpl = vi.fn(async () => {
      throw new Error('ECONNREFUSED');
    }) as unknown as typeof fetch;

    const client = new CensorClient({ fetchImpl, onFallback });
    const result = await client.censor('paga por Zelle 664-123-4567');

    // Fail closed: still redacted, never raw.
    expect(result.isCensored).toBe(true);
    expect(result.sanitizedText).toContain(REDACTED_PHONE);
    expect(result.sanitizedText).toContain(REDACTED_INFO);
    expect(onFallback).toHaveBeenCalled();
  });

  it('falls back when the engine returns a non-2xx status', async () => {
    const fetchImpl = fakeFetch({}, { ok: false, status: 503 });
    const client = new CensorClient({ fetchImpl });

    const result = await client.censor('llama al 664-123-4567');
    expect(result.isCensored).toBe(true);
    expect(result.sanitizedText).toContain(REDACTED_PHONE);
  });

  it('defends against an engine that claims text is clean', async () => {
    // A compromised/misconfigured engine must not let a phone number through.
    const fetchImpl = fakeFetch({ sanitized_text: 'llama al 664-123-4567', is_censored: false });
    const client = new CensorClient({ fetchImpl });

    const result = await client.censor('llama al 664-123-4567');
    expect(result.isCensored).toBe(true);
    expect(result.sanitizedText).not.toContain('664');
  });

  it('trusts the engine for clean text', async () => {
    const fetchImpl = fakeFetch({ sanitized_text: 'hola que tal', is_censored: false });
    const client = new CensorClient({ fetchImpl });

    const result = await client.censor('hola que tal');
    expect(result.isCensored).toBe(false);
    expect(result.sanitizedText).toBe('hola que tal');
  });
});
