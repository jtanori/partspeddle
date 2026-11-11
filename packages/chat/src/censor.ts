/**
 * Anti-leakage censorship (Issue #9).
 *
 * Every chat message is screened before it is emitted to the other party.
 * Buyers and sellers must not be able to move a deal off-platform, so contact
 * details and payment-bypass phrases are redacted in both English and Spanish.
 *
 * Acceptance criteria:
 *   Given 'llama a mi celular 664-123-4567 o paga por Zelle'
 *   Then the recipient receives
 *        'llama a mi celular [PHONE REDACTED] o paga por [LINK/INFO REDACTED]'
 *   And the message is flagged isCensored.
 */

export const REDACTED_PHONE = '[PHONE REDACTED]';
export const REDACTED_EMAIL = '[EMAIL REDACTED]';
export const REDACTED_INFO = '[LINK/INFO REDACTED]';

export type CensorCategory = 'phone' | 'email' | 'bypass';

export interface CensorMatch {
  category: CensorCategory;
  /** The exact substring that was removed (for admin audit, never leaked). */
  matched: string;
}

export interface CensorResult {
  /** Text safe to deliver to the other party. */
  sanitizedText: string;
  isCensored: boolean;
  matches: CensorMatch[];
}

// ─── Patterns ────────────────────────────────────────

/**
 * Email addresses, including obfuscated spacing like "juan @ gmail . com".
 */
const EMAIL_RE = /[a-z0-9._%+-]+\s*@\s*[a-z0-9.-]+\s*\.\s*[a-z]{2,}/gi;

/**
 * Phone numbers, US/CA/MX formats.
 *
 * Matches:
 *   664-123-4567 / 664.123.4567 / 664 123 4567
 *   (664) 123-4567
 *   +52 664 123 4567 / +1 (619) 555-0100
 *   6641234567 (10 consecutive digits)
 *   +52 1 664 123 4567 (MX mobile with the legacy "1")
 *
 * Deliberately does NOT match:
 *   order numbers, years, prices, part numbers such as 52119-0R050, or
 *   short number sequences under 10 digits.
 */
const PHONE_RE = new RegExp(
  [
    // international prefix (optional)
    String.raw`(?:\+\s?\d{1,3}[\s.-]?)?`,
    // area code, optionally parenthesised
    String.raw`(?:\(\s?\d{2,4}\s?\)\s?|\d{2,4}[\s.-]?)`,
    // MX mobile "1" after country code 52, or a plain subscriber block
    String.raw`(?:1[\s.-]?)?`,
    String.raw`\d{3,4}[\s.-]?\d{4}`,
  ].join(''),
  'g',
);

/** A bare run of 10+ digits is a phone number even without separators. */
const BARE_PHONE_RE = /(?<![\w.-])\+?\d{10,15}(?![\w.-])/g;

// ─── Bypass vocabulary ───────────────────────────────

/** Platforms used to move a deal off-marketplace. */
const PLATFORM_TERMS = [
  // Every common misspelling: whatsapp, WhatssApp, wasap, watsapp, wsp...
  'wh?a?t+s*\\s?a+p{1,2}',
  'wsp',
  'wasap',
  'telegram',
  'messenger',
  'face\\s?book',
  'instagram',
  'insta',
  'zelle',
  'venmo',
  'cash\\s?app',
  'pay\\s?pal',
  'mercado\\s?pago',
  'oxxo',
  'bitcoin',
  'crypto',
  'usdt',
];

/** Spanish/English phrases that request an off-platform payment. */
const BYPASS_PHRASES = [
  'pago\\s+por\\s+fuera',
  'paga\\s+por\\s+fuera',
  'pagar\\s+por\\s+fuera',
  'pago\\s+afuera',
  'por\\s+fuera\\s+de\\s+la\\s+plataforma',
  'fuera\\s+de\\s+la\\s+app',
  'off\\s*(?:the\\s*)?platform',
  'off[\\s-]?site',
  'pay\\s+me\\s+directly',
  'paga(?:me|rme)?\\s+directo',
  'transferencia\\s+directa',
  'deposito\\s+directo',
  'sin\\s+comision',
  'evita\\s+la\\s+comision',
];

/**
 * Bypass detection.
 *
 * Note: words like "celular" and "teléfono" are NOT redacted — the acceptance
 * criteria keeps "llama a mi celular" intact and only removes the number.
 * Redacting the noun would mangle legitimate messages without adding safety.
 */
const BYPASS_RE = new RegExp(`(?:${[...PLATFORM_TERMS, ...BYPASS_PHRASES].join('|')})`, 'gi');

/**
 * Screens a message and returns the deliverable text plus an audit trail.
 *
 * Redaction runs email → phone → bypass so a phone number embedded in an email
 * is not double-redacted, and the placeholder text itself is never re-scanned.
 */
export function censorMessage(raw: string): CensorResult {
  const matches: CensorMatch[] = [];
  let text = typeof raw === 'string' ? raw : '';

  const replaced = (pattern: RegExp, replacement: string, category: CensorCategory) => {
    text = text.replace(pattern, (match) => {
      matches.push({ category, matched: match });
      return replacement;
    });
  };

  replaced(EMAIL_RE, REDACTED_EMAIL, 'email');
  replaced(PHONE_RE, REDACTED_PHONE, 'phone');
  replaced(BARE_PHONE_RE, REDACTED_PHONE, 'phone');
  replaced(BYPASS_RE, REDACTED_INFO, 'bypass');

  // Collapse runs of identical placeholders from multiple passes.
  text = text.replace(/(\[(?:PHONE|EMAIL|LINK\/INFO) REDACTED\])(?:\s*\1)+/g, '$1');

  return {
    sanitizedText: text,
    isCensored: matches.length > 0,
    matches,
  };
}

/** Convenience wrapper when only the sanitized body is needed. */
export function sanitizeText(raw: string): string {
  return censorMessage(raw).sanitizedText;
}

/** True when a message would be censored — useful for pre-send UI hints. */
export function containsSensitiveContent(raw: string): boolean {
  return censorMessage(raw).isCensored;
}
