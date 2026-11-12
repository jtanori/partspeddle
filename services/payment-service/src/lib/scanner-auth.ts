/**
 * Authentication for the border scanner (Issue #8 security follow-up).
 *
 * The scanner is a parcel-driver PDA hitting `/border-scan/:orderId`, the one
 * endpoint that releases escrowed funds. It authenticates with a shared
 * secret rather than a user JWT.
 *
 * This was previously inline and fail-OPEN:
 *
 *     const expected = process.env.BORDER_SCANNER_SECRET;
 *     if (expected) { ...check... }   // unset == no auth at all
 *
 * A missing secret silently disabled authentication, so anyone who could reach
 * the route could pay out an order. Money-moving paths must fail closed, so
 * that decision now lives here as a pure, testable function.
 */

export type ScannerAuthResult =
  { ok: true } | { ok: false; status: 401 | 503; code: string; error: string };

/**
 * Decide whether a border-scan request is authorised.
 *
 * - No configured secret  -> 503 SCANNER_AUTH_UNCONFIGURED (fail closed)
 * - Wrong/missing header  -> 401 SCANNER_UNAUTHORIZED
 * - Matching header       -> ok
 */
export function authenticateScanner(
  provided: string | string[] | undefined,
  expected: string | undefined,
): ScannerAuthResult {
  if (!expected) {
    return {
      ok: false,
      status: 503,
      code: 'SCANNER_AUTH_UNCONFIGURED',
      error: 'Scanner authentication is not configured',
    };
  }

  // Fastify types headers as string | string[]; a repeated header must not
  // accidentally match by coercion.
  const value = Array.isArray(provided) ? provided[0] : provided;

  if (value !== expected) {
    return {
      ok: false,
      status: 401,
      code: 'SCANNER_UNAUTHORIZED',
      error: 'Unauthorized',
    };
  }

  return { ok: true };
}
