/**
 * Image validation & rendition planning.
 *
 * This package is a *library*, not a service. The HTTP surface for uploads is
 * the Rust `image-pipeline` engine on :5006, which the gateway proxies at
 * `/api/v1/images`; re-implementing `/upload` here would give two competing
 * implementations and the gateway would only ever reach one of them.
 *
 * `package.json` points `main`/`types` at this file so the stated entry point
 * actually exists. There is deliberately no `dev` script.
 */
export * from './lib/derive';
