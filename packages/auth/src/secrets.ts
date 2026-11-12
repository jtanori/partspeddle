/**
 * Secret resolution for auth material (Issue #2 security follow-up).
 *
 * Why this exists
 * ---------------
 * JWT_SECRET was read as `process.env.JWT_SECRET ?? 'dev-secret-…'` in four
 * places. In production that is a silent catastrophe: if the variable is
 * missing from the environment, the service boots happily and signs every
 * token with a secret that is published in this repository. Anyone can then
 * forge a token for any user, including an admin.
 *
 * The rule: a development default is allowed, a *production* default is not.
 * When NODE_ENV is 'production' and the variable is absent, boot must fail
 * loudly rather than degrade silently.
 */

/** The development-only fallbacks. Never valid in production. */
export const DEV_JWT_SECRET = 'dev-secret-change-me-in-prod-at-least-32';
export const DEV_COOKIE_SECRET = 'change-me-in-prod';

export interface ResolveSecretOptions {
  /** Environment variable name, used in the error message. */
  name: string;
  /** Value to use outside production. */
  devFallback: string;
  /** Injected environment; defaults to `process.env`. */
  env?: NodeJS.ProcessEnv;
}

/**
 * Resolve a secret, throwing in production when it is not configured.
 *
 * Outside production the dev fallback is returned so `make dev` keeps working
 * on a fresh clone with no `.env`.
 */
export function resolveSecret({
  name,
  devFallback,
  env = process.env,
}: ResolveSecretOptions): string {
  const value = env[name];

  if (value && value.length > 0) return value;

  if (env.NODE_ENV === 'production') {
    throw new Error(
      `${name} is not set. Refusing to start in production with the built-in development default — ` +
        'set it to a strong random value.',
    );
  }

  return devFallback;
}

/** JWT signing secret. Throws in production when unset. */
export function resolveJwtSecret(env: NodeJS.ProcessEnv = process.env): string {
  return resolveSecret({ name: 'JWT_SECRET', devFallback: DEV_JWT_SECRET, env });
}

/** Cookie signing secret. Throws in production when unset. */
export function resolveCookieSecret(env: NodeJS.ProcessEnv = process.env): string {
  return resolveSecret({ name: 'COOKIE_SECRET', devFallback: DEV_COOKIE_SECRET, env });
}
