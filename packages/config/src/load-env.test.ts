import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { findEnvFile, parseEnv } from './load-env';

describe('parseEnv', () => {
  it('parses KEY=value pairs', () => {
    expect(parseEnv('DATABASE_URL=postgresql://u:p@localhost:5432/db')).toEqual({
      DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
    });
  });

  it('strips surrounding double and single quotes', () => {
    const parsed = parseEnv(['A="quoted value"', "B='single quoted'"].join('\n'));
    expect(parsed.A).toBe('quoted value');
    expect(parsed.B).toBe('single quoted');
  });

  it('ignores comments, blank lines and lines without "="', () => {
    const parsed = parseEnv(
      ['# a comment', '', 'VALID=1', 'not a pair', '  # indented comment'].join('\n'),
    );
    expect(parsed).toEqual({ VALID: '1' });
  });

  it('keeps a value containing "=" intact', () => {
    expect(parseEnv('TOKEN=abc=def==').TOKEN).toBe('abc=def==');
  });

  it('does not expand ${...} placeholders', () => {
    // Expanding would silently inject undefined into a connection string.
    expect(parseEnv('URL=${HOST}/path').URL).toBe('${HOST}/path');
  });

  it('keeps an empty value', () => {
    expect(parseEnv('SENTRY_DSN=')).toEqual({ SENTRY_DSN: '' });
  });

  it('handles CRLF line endings', () => {
    expect(parseEnv('A=1\r\nB=2\r\n')).toEqual({ A: '1', B: '2' });
  });

  it('parses the repo .env.example without dropping keys', () => {
    const raw = readFileSync(join(__dirname, '../../../.env.example'), 'utf8');
    const parsed = parseEnv(raw);

    expect(Object.keys(parsed).length).toBeGreaterThan(30);
    expect(parsed.DATABASE_URL).toBe('postgresql://pp_user:pp_pass@localhost:5432/partspeddle');
    expect(parsed.JWT_SECRET).toBe('change-me-to-a-long-random-string-in-prod');
  });
});

describe('findEnvFile', () => {
  it('finds .env in a parent directory', () => {
    const root = mkdtempSync(join(tmpdir(), 'pp-env-'));
    writeFileSync(join(root, '.env'), 'A=1');

    const nested = join(root, 'services', 'user-service', 'src');
    mkdirSync(nested, { recursive: true });

    expect(findEnvFile(nested)).toBe(join(root, '.env'));
  });

  it('returns null when no ancestor directory has a .env', () => {
    const root = mkdtempSync(join(tmpdir(), 'pp-noenv-'));
    const nested = join(root, 'a', 'b');
    mkdirSync(nested, { recursive: true });

    expect(findEnvFile(nested)).toBeNull();
  });
});
