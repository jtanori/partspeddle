import { describe, expect, it } from 'vitest';
import {
  REDACTED_EMAIL,
  REDACTED_INFO,
  REDACTED_PHONE,
  censorMessage,
  containsSensitiveContent,
  sanitizeText,
} from './censor';

/**
 * Issue #9 acceptance criteria:
 *   Given a user typing 'llama a mi celular 664-123-4567 o paga por Zelle'
 *   When message is sent
 *   Then recipient receives
 *        'llama a mi celular [PHONE REDACTED] o paga por [LINK/INFO REDACTED]'
 *   And warning flag is raised on message record
 */
describe('Issue #9 acceptance criteria', () => {
  it('redacts the phone and the Zelle mention exactly as specified', () => {
    const result = censorMessage('llama a mi celular 664-123-4567 o paga por Zelle');

    expect(result.sanitizedText).toBe(
      'llama a mi celular [PHONE REDACTED] o paga por [LINK/INFO REDACTED]',
    );
    expect(result.isCensored).toBe(true);
    expect(result.matches.map((m) => m.category).sort()).toEqual(['bypass', 'phone']);
  });

  it('keeps "celular" intact — only the number is removed', () => {
    const result = censorMessage('llama a mi celular 664-123-4567');
    expect(result.sanitizedText).toContain('celular');
    expect(result.sanitizedText).not.toContain('664');
  });
});

describe('phone number redaction', () => {
  it.each([
    '664-123-4567',
    '664.123.4567',
    '664 123 4567',
    '(664) 123-4567',
    '+52 664 123 4567',
    '+1 (619) 555-0100',
    '+526641234567',
    '6641234567',
    '+52 1 664 123 4567',
  ])('redacts %s', (phone) => {
    const result = censorMessage(`mi numero es ${phone} gracias`);
    expect(result.sanitizedText).toContain(REDACTED_PHONE);
    expect(result.isCensored).toBe(true);
    // No digits from the number survive.
    expect(result.sanitizedText).not.toMatch(/664|619|555|123.?4567/);
  });

  it('redacts a phone embedded in surrounding text', () => {
    expect(sanitizeText('marca al 6641234567 ok')).toBe(`marca al ${REDACTED_PHONE} ok`);
  });
});

describe('email redaction', () => {
  it('redacts a plain address', () => {
    expect(sanitizeText('escribeme a juan.perez@gmail.com')).toBe(`escribeme a ${REDACTED_EMAIL}`);
  });

  it('redacts obfuscated addresses with spaces', () => {
    const result = censorMessage('contacto: juan @ hotmail . com');
    expect(result.sanitizedText).toContain(REDACTED_EMAIL);
    expect(result.isCensored).toBe(true);
  });
});

describe('platform bypass phrases', () => {
  it.each([
    'mandame whatsapp',
    'mi WhatssApp es este',
    'paga por zelle',
    'te paso por Venmo',
    'usemos cash app',
    'pago por fuera',
    'págame por fuera de la app',
    'let us do this off platform',
    'pay me directly',
    'transferencia directa',
    'deposito directo',
    'evita la comision',
    'mercado pago',
  ])('redacts "%s"', (phrase) => {
    expect(containsSensitiveContent(phrase)).toBe(true);
    expect(sanitizeText(phrase)).toContain(REDACTED_INFO);
  });

  it('is case-insensitive', () => {
    expect(sanitizeText('WHATSAPP')).toBe(REDACTED_INFO);
    expect(sanitizeText('ZeLlE')).toBe(REDACTED_INFO);
  });
});

describe('false positives', () => {
  it.each([
    '¿Tienes el bumper delantero para RAV4 2017?',
    'Do you have the alternator for a 2015 Camry?',
    'El precio es 250 dólares, ¿te parece?',
    'part number 52119-0R050',
    'order #12345',
    '¿Cuál es el teléfono de la tienda?',
    'envío a Tijuana',
    'The part is in good condition, grade A',
    '2017 Toyota RAV4',
  ])('leaves legitimate message untouched: %s', (message) => {
    const result = censorMessage(message);
    expect(result.sanitizedText).toBe(message);
    expect(result.isCensored).toBe(false);
  });

  it('does not mangle a part number that looks numeric-ish', () => {
    const result = censorMessage('52119-0R050 en existencia');
    expect(result.sanitizedText).toBe('52119-0R050 en existencia');
  });

  it('does not treat a short number as a phone', () => {
    expect(censorMessage('son 250').isCensored).toBe(false);
    expect(censorMessage('2017').isCensored).toBe(false);
  });
});

describe('audit trail', () => {
  it('records every redacted substring for admin review', () => {
    const result = censorMessage('llama al 664-123-4567 o escribeme a a@b.com y paga por Zelle');

    expect(result.matches).toHaveLength(3);
    expect(result.matches.find((m) => m.category === 'phone')?.matched).toBe('664-123-4567');
    expect(result.matches.find((m) => m.category === 'email')?.matched).toBe('a@b.com');
    expect(result.matches.find((m) => m.category === 'bypass')?.matched).toBe('Zelle');
  });

  it('reports no matches for clean text', () => {
    expect(censorMessage('hola').matches).toEqual([]);
  });
});

describe('robustness', () => {
  it('handles empty and whitespace-only input', () => {
    expect(censorMessage('')).toEqual({ sanitizedText: '', isCensored: false, matches: [] });
    expect(censorMessage('   ').isCensored).toBe(false);
  });

  it('does not re-redact the placeholders it inserts', () => {
    const once = sanitizeText('llama al 664-123-4567');
    const twice = sanitizeText(once);
    expect(twice).toBe(once);
    expect(twice).not.toContain('REDACTED] REDACTED]');
  });

  it('collapses adjacent duplicate placeholders', () => {
    const result = censorMessage('664-123-4567 y 619-555-0100');
    expect(result.sanitizedText).toBe(`${REDACTED_PHONE} y ${REDACTED_PHONE}`);
  });

  it('handles a very long message without catastrophic backtracking', () => {
    const long = 'mensaje legitimo sobre autopartes '.repeat(500);
    const start = Date.now();
    censorMessage(long);
    expect(Date.now() - start).toBeLessThan(2000);
  });
});
