## 🔗 Issue

Closes #19. Also lands `plans/2026-11-17-open-issues-19-23-24-25.md`, the plan for this issue and the three after it — it is context for the four, and this is the first of them.

## 📐 Independent Plan vs Issue Plan — Alignment Check

| #19 requirement                    | How this PR meets it                                                                                                       |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `/api/v1/profile` → `:4001`        | Upstream added, port asserted                                                                                              |
| `/api/v1/addresses` → `:4002`      | Upstream added, port asserted                                                                                              |
| `/api/v1/saved-vehicles` → `:4002` | Upstream added, port asserted                                                                                              |
| `/api/v1/sellers` → `:4002`        | Mounted and public, missing from both the issue and the table; added after auditing every `prefix:` under `services/*/src` |
| `/health` lists every upstream     | No code change needed: `/health` maps the table; the test asserts the four prefixes appear, not only the count             |
| No catch-all proxy                 | Asserted: an unmounted prefix still returns 404                                                                            |
| No service prefixes renamed        | No file under `services/` is touched                                                                                       |

## 🧾 Evidence Provenance

| #   | Claim                                                      | Label    | Evidence                                                                                |
| --- | ---------------------------------------------------------- | -------- | --------------------------------------------------------------------------------------- |
| 1   | the prefixes were missing                                  | EXECUTED | test written first: `expected [ '/api/v1/search', …(13) ] to include '/api/v1/profile'` |
| 2   | the table now carries them at the right ports              | EXECUTED | `6 passed (6)`, including the port expectations                                         |
| 3   | no catch-all was introduced                                | EXECUTED | `/api/v1/not-a-mount` → `404`                                                           |
| 4   | types and formatting                                       | EXECUTED | `tsc --noEmit` rc=0, `prettier --check` clean                                           |
| 5   | a live request through `:4000` returns 401 rather than 404 | NOT RUN  | needs the compose stack up; the commands are below                                      |

## ✅ Definition of Done — Checklist

- [x] Each prefix is in the table, with its port asserted
- [x] `/health` lists the new upstreams
- [x] An unmounted prefix still 404s
- [x] Test written before the entry, and observed failing
- [ ] Live matrix through `:4000` — `NOT RUN`, needs a running stack

## 🧪 Test Evidence

```
before the entries (test written first):
  → expected [ '/api/v1/search', …(13) ] to include '/api/v1/profile'
  Tests  1 failed | 4 passed (5)

after:
  ✓ src/gateway.test.ts  (6 tests) 161ms
  Tests  6 passed (6)

tsc --noEmit rc=0
prettier: All matched files use Prettier code style!
```

revert -> expected [ '/api/v1/search', …(13) ] to include '/api/v1/profile'

The live matrix, for whoever has the stack up:

```bash
curl -s -o /dev/null -w '%{http_code}\n' localhost:4000/api/v1/profile/me          # 401
curl -s -o /dev/null -w '%{http_code}\n' localhost:4000/api/v1/addresses          # 401
curl -s -o /dev/null -w '%{http_code}\n' localhost:4000/api/v1/saved-vehicles     # 401
curl -s localhost:4000/health | jq -r '.upstreams[].prefix'                       # 18 entries
```

`401` is the success case: it means the gateway reached the service and the service answered. `404` means the routing fix did not take effect.

## 🖥 Manual Verification

Not performed against a running stack — see the `NOT RUN` row. Everything asserted here is at the routing-table level, which is where the bug lives: a missing entry in a declarative table. The one thing this cannot prove is that the services actually mount those prefixes; that is asserted by the services themselves and was verified by reading their route registration, not by a request.

## 🚫 Anti-Scope Compliance

`apps/api-gateway/src/index.ts` and its test only. No catch-all proxy, no prefix renames, no service change, no new dependency. The plan document is additive.

## 🔒 Security & Observability Checklist

- No new public surface: all four prefixes are already served publicly on their service ports. The gateway makes them reachable at the address clients already use, which is the intent.
- `/api/v1/profile` is behind `requireAuth`, so the 401 in the matrix is the expected answer, not a bypass.
- `/health` now discloses four more prefixes. It already disclosed fourteen, and it is unauthenticated by design.

## ⏪ Rollback Verified

Revert the commit. The upstream list is declarative and the proxy registrations are driven by it, so removal restores the previous routing exactly — including the 404s.

## 🔁 Review Rounds

**Round 1** (self-review): the port map in the test was extended as well as the prefix list — presence alone would have passed even with `/api/v1/profile` pointed at user-service.

**Round 2** (external review, five findings, all addressed):

1. `/api/v1/sellers` was still unreachable — added, with prefix, port, health and forwarding expectations. An audit of every `prefix:` under `services/*/src` confirms no other mounted service prefix is missing.
2. The port assertion was vacuous when the env var was set — it built its expected string from the same variable that configured the upstream. It now parses `new URL(upstream.url).port`; with `AUTH_SERVICE_URL=http://localhost:4002` the suite fails.
3. No forwarding test covered the new prefixes — the existing one is now a loop over five paths across both upstream owners. The control that reaches it points the _table_ at a dead port (`/api/v1/addresses was not proxied: expected 500 to be 200`); setting `USER_SERVICE_URL` in the environment does not, because the test overwrites it with its own stub. Round-3 review caught that misattribution and this line replaces it.
4. `/health` asserted only the count — it now asserts the four new prefixes appear.
5. Plan nits: 18 entries not 8, the baseline records `f49ee5e` as history rather than a live claim, and the observed failure is `1 failed | 4 passed`.

Out of scope and reported, not fixed: `/api/v1/users` and `/api/v1/chat` are proxied to prefixes no service mounts (`user-service` mounts three prefixes, none of them `/users`), and the engine surface has its own gaps (`/api/v1/vehicles`, `/api/v1/parts`, `/api/v1/categories` unproxied; `/api/v1/search` points at an indexer with no routes). Those are pre-existing and belong in an audit issue of their own.

## ℹ️ Advisory Mode Note

CI runs zero steps (billing), so this is local evidence from a clean clone at `main`. The gateway suite is inside `pnpm test`, which `preflight.sh` does not run — the same gap named in the plan.
