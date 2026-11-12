/**
 * Search telemetry (Issue #7).
 *
 * Zero-result searches are logged so the synonym model can be improved from
 * real buyer language ("defensa" for bumper, "calavera" for taillight).
 */
import type { SanitizedQuery } from './query';

export interface SearchEventInput {
  rawQuery: string;
  sanitized: SanitizedQuery;
  /** Hits returned by Typesense. */
  resultCount: number;
  locale?: 'en' | 'es';
  variant?: 'A' | 'B';
  sessionId?: string;
  userId?: string;
}

export interface SearchEventRecord {
  query: string;
  locale: string;
  resultCount: number;
  variant: string;
  canonicalTerms: string[];
  detectedYear: number | null;
  isZeroResult: boolean;
  sessionId: string | null;
  userId: string | null;
}

/**
 * Builds the row to insert into `search_events`.
 *
 * The query is truncated to 200 chars to match the sanitiser's limit and to
 * keep unbounded user input out of the analytics table.
 */
export function buildSearchEvent(input: SearchEventInput): SearchEventRecord {
  const resultCount = Number.isFinite(input.resultCount)
    ? Math.max(0, Math.trunc(input.resultCount))
    : 0;

  return {
    query: (input.rawQuery ?? '').slice(0, 200),
    locale: input.locale ?? 'en',
    resultCount,
    variant: input.variant ?? 'A',
    canonicalTerms: input.sanitized.canonicalTerms,
    detectedYear: input.sanitized.detectedYear,
    isZeroResult: resultCount === 0,
    sessionId: input.sessionId ?? null,
    userId: input.userId ?? null,
  };
}

/** True when a search deserves synonym-model attention. */
export function isZeroResult(event: SearchEventRecord): boolean {
  return event.isZeroResult;
}
