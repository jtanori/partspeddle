import { describe, expect, it } from 'vitest';

import {
  DEV_COOKIE_SECRET,
  DEV_JWT_SECRET,
  resolveCookieSecret,
  resolveJwtSecret,
  resolveSecret,
} from './secrets';

describe('resolveSecret', () => {
  it('returns the configured value when present', () => {
    const value = resolveSecret({
      name: 'JWT_SECRET',
      devFallback: 'dev',
      env: { NODE_ENV: 'production', JWT_SECRET: 'a-real-secret' } as NodeJS.ProcessEnv,
    });
    expect(value).toBe('a-real-secret');
  });

  it('uses the development fallback outside production', () => {
    const value = resolveSecret({
      name: 'JWT_SECRET',
      devFallback: 'dev',
      env: { NODE_ENV: 'development' } as NodeJS.ProcessEnv,
    });
    expect(value).toBe('dev');
  });

  it('treats an empty string as unset', () => {
    const value = resolveSecret({
      name: 'JWT_SECRET',
      devFallback: 'dev',
      env: { NODE_ENV: 'development', JWT_SECRET: '' } as NodeJS.ProcessEnv,
    });
    expect(value).toBe('dev');
  });

  it('throws in production when the variable is missing', () => {
    // The bug this guards: a published default secret silently signing tokens.
    expect(() =>
      resolveSecret({
        name: 'JWT_SECRET',
        devFallback: 'dev',
        env: { NODE_ENV: 'production' } as NodeJS.ProcessEnv,
      }),
    ).toThrow(/JWT_SECRET is not set/);
  });

  it('throws in production when the variable is an empty string', () => {
    expect(() =>
      resolveSecret({
        name: 'COOKIE_SECRET',
        devFallback: 'dev',
        env: { NODE_ENV: 'production', COOKIE_SECRET: '' } as NodeJS.ProcessEnv,
      }),
    ).toThrow(/COOKIE_SECRET is not set/);
  });
});

describe('resolveJwtSecret / resolveCookieSecret', () => {
  it('throws in production without configuration', () => {
    expect(() => resolveJwtSecret({ NODE_ENV: 'production' } as NodeJS.ProcessEnv)).toThrow(
      /JWT_SECRET/,
    );
    expect(() => resolveCookieSecret({ NODE_ENV: 'production' } as NodeJS.ProcessEnv)).toThrow(
      /COOKIE_SECRET/,
    );
  });

  it('falls back to the documented dev values outside production', () => {
    expect(resolveJwtSecret({ NODE_ENV: 'test' } as NodeJS.ProcessEnv)).toBe(DEV_JWT_SECRET);
    expect(resolveCookieSecret({} as NodeJS.ProcessEnv)).toBe(DEV_COOKIE_SECRET);
  });

  it('never returns the dev fallback in production, even indirectly', () => {
    let secret = '';
    try {
      secret = resolveJwtSecret({ NODE_ENV: 'production' } as NodeJS.ProcessEnv);
    } catch {
      secret = 'threw';
    }
    expect(secret).not.toBe(DEV_JWT_SECRET);
  });
});
