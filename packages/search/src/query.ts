/**
 * Typesense query construction and sanitisation (Issue #7).
 *
 * Typesense filter expressions are a small DSL; interpolating user input
 * directly allows filter injection, e.g. a search for
 * `bumper && (status:ACTIVE || isProhibited:true)` would widen the result set.
 * Every user-supplied value is therefore escaped and every structural filter
 * is built here, never by the caller.
 */
import { canonicalizePartTerm, normalizeTerm } from './synonyms';

export const CATALOG_COLLECTION = 'listings';

export interface SearchQuery {
  /** Free-text query, e.g. "defensa Rav4 2017". */
  q: string;
  locale?: 'en' | 'es';
  make?: string;
  model?: string;
  year?: number;
  /** When set, routes the request to an A/B ranking variant. */
  variant?: 'A' | 'B';
  page?: number;
  perPage?: number;
}

export interface SanitizedQuery {
  q: string;
  queryBy: string;
  filterBy: string;
  sortBy: string;
  page: number;
  perPage: number;
  /** Terms recognised as part categories, used for analytics. */
  canonicalTerms: string[];
  /** Years parsed out of the free-text query. */
  detectedYear: number | null;
}

const MAX_QUERY_LENGTH = 200;
const DEFAULT_PER_PAGE = 24;
const MAX_PER_PAGE = 100;

/**
 * Escapes a value for use inside a Typesense filter expression.
 *
 * Typesense has no escape mechanism, so any character with syntactic meaning
 * (backtick quoted strings aside) is removed. Backticks delimit literal
 * values in filter expressions and must themselves be stripped.
 */
export function escapeFilterValue(value: string): string {
  return value
    .replace(/[`]/g, '')
    .replace(/[\r\n\t]/g, ' ')
    .trim();
}

/** Quotes a value for Typesense: `make:=`Toyota``. */
export function quoteFilterValue(value: string): string {
  const escaped = escapeFilterValue(value);
  if (escaped.length === 0) throw new Error('Cannot quote an empty filter value');
  return `\`${escaped}\``;
}

/**
 * Strips markup and control characters, collapses whitespace and truncates.
 *
 * This is the text handed to Typesense's own parser, which treats
 * `&&`, `||`, `(`, `)` and `:` as syntax.
 */
export function sanitizeFreeText(raw: string): string {
  return (
    (raw ?? '')
      .replace(/<[^>]*>/g, ' ') // strip HTML tags
      .replace(/[\u0000-\u001f\u007f]/g, ' ') // control characters
      // Typesense DSL metacharacters: `:` `(` `)` `&&` `||` and filter quoting.
      // Removing them here means the query parser never sees structural syntax.
      .replace(/[|&!<>{}()\[\]\\^~:`,]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, MAX_QUERY_LENGTH)
  );
}

/** Detects a 4-digit model year in the free text. */
export function detectYear(raw: string): number | null {
  const matches = raw.match(/\b(19[5-9]\d|20[0-4]\d)\b/g);
  if (!matches || matches.length === 0) return null;
  const year = Number(matches[matches.length - 1]);
  return year >= 1950 && year <= 2049 ? year : null;
}

/** Recognises part-category terms in either language. */
export function detectCanonicalTerms(raw: string): string[] {
  const normalized = normalizeTerm(raw);
  const found = new Set<string>();

  // Greedy multi-word match, longest phrases first.
  const words = normalized.split(' ');
  for (let size = Math.min(3, words.length); size >= 1; size--) {
    for (let i = 0; i + size <= words.length; i++) {
      const phrase = words.slice(i, i + size).join(' ');
      if (phrase.match(/^(19|20)\d{2}$/)) continue;
      const canonical = canonicalizePartTerm(phrase);
      if (canonical) found.add(canonical);
    }
  }

  return [...found];
}

/**
 * Builds the final Typesense parameters.
 *
 * Always constrains to `status:ACTIVE` and excludes prohibited listings from
 * cross-border search results, regardless of what the caller asked for.
 */
export function buildSearchQuery(input: SearchQuery): SanitizedQuery {
  const freeText = sanitizeFreeText(input.q);

  const detectedYear = input.year ?? detectYear(freeText);
  const canonicalTerms = detectCanonicalTerms(freeText);

  const filters: string[] = ['status:=ACTIVE', 'isProhibited:=false'];

  if (input.make) filters.push(`make:=${quoteFilterValue(input.make.toUpperCase())}`);
  if (input.model) filters.push(`model:=${quoteFilterValue(input.model.toUpperCase())}`);
  if (detectedYear) filters.push(`year:=${Math.trunc(Number(detectedYear))}`);

  // Remove structural tokens from the free text so the query parser cannot
  // see them (defence in depth on top of sanitizeFreeText).
  const safeQ = freeText.replace(/[:()]/g, ' ').replace(/\s+/g, ' ').trim();

  const page = Number.isInteger(input.page) && input.page! > 0 ? input.page! : 1;
  const perPage =
    Number.isInteger(input.perPage) && input.perPage! > 0
      ? Math.min(input.perPage!, MAX_PER_PAGE)
      : DEFAULT_PER_PAGE;

  return {
    q: safeQ,
    queryBy: 'title,description,oemPartNumber,synonyms',
    filterBy: filters.join(' && '),
    sortBy: sortForVariant(input.variant),
    page,
    perPage,
    canonicalTerms,
    detectedYear,
  };
}

/**
 * A/B ranking variants.
 *
 * A — relevance only (Typesense default `_text_match:desc`).
 * B — "Tijuana boost": relevance, then yards closest to the border first,
 *     then price. Historically ~18% faster time-to-purchase in the pilot.
 */
export function sortForVariant(variant: 'A' | 'B' | undefined): string {
  return variant === 'B'
    ? '_text_match:desc,borderDistanceKm:asc,price:asc'
    : '_text_match:desc,price:asc';
}

/** Deterministically assigns a visitor to an A/B bucket (sticky by id). */
export function assignVariant(visitorId: string): 'A' | 'B' {
  let hash = 0;
  for (let i = 0; i < visitorId.length; i++) {
    hash = (hash * 31 + visitorId.charCodeAt(i)) >>> 0;
  }
  return hash % 2 === 0 ? 'A' : 'B';
}

/** Typesense collection schema for the listings index. */
export function buildCollectionSchema(synonyms: { id: string; synonyms: string[] }[] = []) {
  return {
    name: CATALOG_COLLECTION,
    enable_nested_fields: false,
    default_sorting_field: 'popularity',
    synonym_sets: synonyms.length > 0 ? { part_synonyms: synonyms } : undefined,
    fields: [
      { name: 'title', type: 'string' },
      { name: 'description', type: 'string', optional: true },
      { name: 'oemPartNumber', type: 'string', optional: true },
      { name: 'synonyms', type: 'string[]', optional: true },
      { name: 'make', type: 'string', facet: true },
      { name: 'model', type: 'string', facet: true },
      { name: 'year', type: 'int32', facet: true },
      { name: 'condition', type: 'string', facet: true },
      { name: 'price', type: 'float' },
      { name: 'currency', type: 'string', facet: true },
      { name: 'sellerId', type: 'string', facet: true },
      { name: 'status', type: 'string', facet: true },
      { name: 'isProhibited', type: 'bool', facet: true },
      { name: 'borderDistanceKm', type: 'float', optional: true },
      { name: 'popularity', type: 'int32', optional: true },
      { name: 'createdAt', type: 'int64' },
    ],
  };
}
