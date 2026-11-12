/**
 * Client for the Rust censor-engine (:5003) — Issue #9.
 *
 * All chat messages MUST pass through the censor engine before being emitted.
 *
 * Failure policy — degrade, never bypass:
 * If the engine is unreachable we do NOT deliver raw text. The local
 * TypeScript mirror applies the same three redaction categories (email, phone,
 * info/bypass-phrases) so the anti-leakage rule still holds. The fallback is
 * therefore *closed with respect to raw text*, but it is a WEAKER guarantee
 * than the Rust engine: the rule sets are maintained separately and can drift,
 * and no per-message engine verdict is recorded.
 *
 * `onFallback` exists so that degradation is observable rather than silent —
 * wire it to metrics/alerting before relying on this in production.
 */
import { censorMessage, type CensorResult } from '@partspeddle/chat/censor';

export interface CensorClientOptions {
  baseUrl?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  onFallback?: (error: unknown) => void;
}

export interface CensorEngineResponse {
  sanitized_text: string;
  is_censored: boolean;
  matches?: Array<{ category: string; matched: string }>;
}

export class CensorClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly onFallback?: (error: unknown) => void;

  constructor(options: CensorClientOptions = {}) {
    this.baseUrl = (
      options.baseUrl ??
      process.env.CENSOR_ENGINE_URL ??
      'http://localhost:5003'
    ).replace(/\/$/, '');
    this.timeoutMs = options.timeoutMs ?? 2000;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.onFallback = options.onFallback;
  }

  /**
   * Screens `text`, preferring the Rust engine and degrading to the local
   * mirror when it is unreachable. Never returns raw text.
   */
  async censor(text: string): Promise<CensorResult> {
    try {
      const response = await this.fetchImpl(`${this.baseUrl}/check`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });

      if (!response.ok) {
        throw new Error(`censor-engine responded ${response.status}`);
      }

      const body = (await response.json()) as CensorEngineResponse;

      // Defend against a misbehaving engine: re-run locally if the engine
      // claims clean text that our own rules would censor.
      const local = censorMessage(text);
      if (!body.is_censored && local.isCensored) {
        return local;
      }

      return {
        sanitizedText: body.sanitized_text,
        isCensored: body.is_censored,
        matches: (body.matches ?? []) as CensorResult['matches'],
      };
    } catch (error) {
      this.onFallback?.(error);
      return censorMessage(text);
    }
  }
}
