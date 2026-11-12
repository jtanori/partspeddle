import { describe, expect, it } from 'vitest';

import { authenticateScanner } from '../src/lib/scanner-auth';

describe('border scanner authentication', () => {
  it('accepts the correct secret', () => {
    expect(authenticateScanner('s3cret', 's3cret')).toEqual({ ok: true });
  });

  it('rejects a wrong secret with 401', () => {
    const result = authenticateScanner('nope', 's3cret');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(401);
      expect(result.code).toBe('SCANNER_UNAUTHORIZED');
    }
  });

  it('rejects a missing header with 401', () => {
    const result = authenticateScanner(undefined, 's3cret');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(401);
  });

  it('rejects an empty-string header', () => {
    expect(authenticateScanner('', 's3cret').ok).toBe(false);
  });

  it('fails CLOSED when no secret is configured', () => {
    // Regression: the old code was `if (expected) { ...check... }`, so an unset
    // BORDER_SCANNER_SECRET skipped authentication entirely and let anyone
    // release escrowed funds.
    for (const expected of [undefined, '']) {
      const result = authenticateScanner('anything', expected);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.status).toBe(503);
        expect(result.code).toBe('SCANNER_AUTH_UNCONFIGURED');
      }
    }
  });

  it('does not accept a repeated header that merely contains the secret', () => {
    // Fastify types headers as string | string[]; a duplicated header must not
    // be coerced into a match.
    const result = authenticateScanner(['wrong', 's3cret'], 's3cret');
    expect(result.ok).toBe(false);
  });

  it('is not vulnerable to a timing-safe-irrelevant but simple equality bypass', () => {
    expect(authenticateScanner('s3cret ', 's3cret').ok).toBe(false);
    expect(authenticateScanner('S3CRET', 's3cret').ok).toBe(false);
  });
});
