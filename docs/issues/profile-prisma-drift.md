## Summary

`services/auth-service/src/routes/profile.ts:9,43,49` read `app.prisma`
directly. Under the BDD harness the server is built with an injected repository
(`buildServer({ repository })`), so those routes use a `prisma` stub rather than
the repository the rest of the service uses.

This was raised when the `buildServer` seam was approved for #18 (PR #21,
comment 6870243962) and was **explicitly excluded** from that approval:

> `src/routes/profile.ts:9,43,49`, which still read `app.prisma`, remain outside
> the approval.

No issue tracked it until now. That is the drift the seam approval was meant to
prevent, one level down.

## Evidence

- `profile.ts:9` destructures `prisma` from the app instance.
- `profile.ts:43` and `profile.ts:49` query through it.
- `server.ts` builds the Fastify instance with an injected `repository`
  (`BuildServerDeps`, `buildServer(deps = {})`); the prisma stub at L28-33
  exists so the no-argument production path keeps working.
- Consequence: a BDD scenario that exercised a profile route would run against
  the stub, not the repository. No such scenario exists yet, which is why this
  has not failed anything.

## Falsifiability

A test that fails today and passes after the fix: call `GET /api/v1/profile/me`
through `buildServer({ repository })` with a user seeded in the injected
repository. It fails now because the route never consults that repository.
"Returns 200" is not evidence — the stub can return 200.

## Definition of Done

- [ ] Profile routes read from the injected repository, matching the other
      routes; `app.prisma` is gone from `profile.ts`.
- [ ] The negative control above is committed and fails before the change.
- [ ] `buildServer()` with no arguments still constructs `PrismaClient` and
      `PrismaAuthRepository` (condition 1 of the seam approval).
- [ ] No status-code, response-body or authorization change on any profile
      route.
- [ ] `./scripts/preflight.sh` shows no new FAIL rows.

## What this does not cover

Production behaviour against a real database: no Docker or Postgres was
available when this was filed.

<!-- verify
branch = main
suite = pnpm --filter @partspeddle/auth-service test
-->
