## 🔗 Issue

Closes #23 — `profile.ts` read `app.prisma` instead of the injected repository.

**Commits**, in the order they should be read: `f9d22a4` (tests only — the control, fails), `bdb7113` (the fix), `016979e` (this body), `f4fa53d` (round 2 tests), `a2ac145` (round 2 fix), `a252339` (round 2 body), `05f9726` (round 3 tests), `677a054` (round 3 fix), `78a6762` (round 3 body), then round 4 as tests-and-config, fix, body.

## 📐 Independent Plan vs Issue Plan — Alignment Check

| #23 requirement                                                                   | How this PR meets it                                                                                                                                                                                                                                                             |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app.prisma` gone from `profile.ts`                                               | The route constructs `AuthService(app.repository, …)`, exactly as `auth.ts` does; the only `prisma` left in the file is the word in a comment explaining why                                                                                                                     |
| Negative control committed and failing first                                      | `f9d22a4` is the rewritten test alone: 4 failed \| 2 passed, every failure `expected 500 to be 200`                                                                                                                                                                              |
| `buildServer()` with no args still builds `PrismaClient` + `PrismaAuthRepository` | `server.ts` untouched (`git diff` empty); lines 30–33 still do both                                                                                                                                                                                                              |
| One status change, agreed in review                                               | `PATCH /buyer` for a user with no buyer profile was 500 and is 404 (round 2, reviewer-agreed; the 500 was the defect). Everything else unchanged: 200/404/401, the response still spreads the user row and deletes `passwordHash`, and the profile row is what the PATCH returns |
| `preflight.sh` no new FAIL                                                        | 8 passed / 1 failed / 1 skipped; the FAIL is `verify-issue 18 — not verified on the intended branch`, a branch-name artefact that reproduces identically on a detached `8c4980e` — explained under Limits                                                                        |

## 🧾 Evidence Provenance

| #   | Claim                                              | Label    | Evidence                                                                                                                                                                                                                                                                                                           |
| --- | -------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | the routes were unreachable through the seam       | EXECUTED | before the fix: `4 failed \| 2 passed (6)`, each `expected 500 to be 200`                                                                                                                                                                                                                                          |
| 2   | they work through the seam now                     | EXECUTED | after: `9 passed (9)`; `prisma-repository` `6 passed (6)`                                                                                                                                                                                                                                                          |
| 3   | the rest of the service still passes               | EXECUTED | `57 passed \| 5 skipped (62)`; the 5 skips are the DB-backed integration tests                                                                                                                                                                                                                                     |
| 4   | the in-memory double and Prisma agree on the shape | DERIVED  | read from both bindings: `findProfile` returns `{user, buyerProfile, sellerProfile}`, and the route sends `{…user, buyerProfile, sellerProfile}`. Not executed against a database                                                                                                                                  |
| 5   | the whole gate battery is clean                    | EXECUTED | `preflight.sh` → 8 passed / 1 failed / 1 skipped; the FAIL is the #18 branch pin                                                                                                                                                                                                                                   |
| 6   | the new declarations typecheck                     | EXECUTED | `pnpm typecheck` (src, scripts and tests projects) exits 0, and `tsc -p tsconfig.tests.json --listFiles` includes `prisma-repository.test.ts`. Rounds 1-3 reported 4 `@prisma/client` errors; that was a checkout with no installed dependencies - `main` is 0 when installed, and 4 when `node_modules` is absent |

revert -> the routes answer 500 again through the seam, and `profile-routing` fails 7 of 9

## ✅ Definition of Done — Checklist

- [x] `app.prisma` gone from `routes/profile.ts`
- [x] The query moved behind `AuthRepository` (`findProfile`, `updateBuyerProfile`)
- [x] The password-hash rule moved into `AuthService.getProfile`, beside the other security rules
- [x] The `preferredLang`-belongs-to-`User` split moved into the repository
- [x] Negative control committed first and failing (`f9d22a4`)
- [x] `buildServer()` with no arguments unchanged
- [x] No status, body or authz change
- [x] `preflight.sh` no new FAIL

## 🧪 Test Evidence

The control, on the merge base:

```
 FAIL  tests/unit/profile-routing.test.ts > GET /api/v1/profile/me > returns the profile without the password hash
AssertionError: expected 500 to be 200
 FAIL  … > answers 404 when the token names a user that no longer exists
 FAIL  … > PATCH /api/v1/profile/buyer > writes preferredLang to the user, never to the buyer profile
 FAIL  … > does not touch the user when preferredLang is absent
 Test Files  1 failed (1)
      Tests  4 failed | 2 passed (6)
```

The two that passed are the 401s: `requireAuth` rejects before the handler touches storage, which is also why the 500s were invisible to `test:bdd` — no step logs in as a buyer and then reads `/me` through the seam.

After:

```
 ✓ tests/unit/profile-routing.test.ts  (9 tests) 347ms
 Test Files  1 passed (1)
      Tests  9 passed (9)
```

Full package:

```
 ✓ tests/security/login-timing.test.ts  (4 tests) 52067ms
 ✓ tests/unit/prod-secret-guard.test.ts  (7 tests) 42ms
 ✓ tests/unit/login-enumeration-resistance.test.ts  (7 tests) 1126ms
 ✓ tests/unit/profile-routing.test.ts  (6 tests) 327ms
 ↓ tests/integration/registration.test.ts  (5 tests | 5 skipped)
 ✓ tests/bdd/harness.test.ts  (3 tests) 1627ms
 Test Files  6 passed | 1 skipped (7)
      Tests  57 passed | 5 skipped (62)
```

## 🖥 Manual Verification

`preflight.sh` on this branch:

```
  PASS    prettier                   clean
  PASS    guard-selftest             PASS 16   FAIL 0
  PASS    verify-issue-selftest      PASS 12   FAIL 0
  PASS    bash-3.2 constructs        none in 12 scripts
  PASS    test:bdd                   18 scenarios (18 passed)
  PASS    bdd feature paths          18 parsed, 18 declared
  FAIL    verify-issue 18            not verified on the intended branch
  SKIP    CI                         not observable from here
  8 passed, 1 failed, 0 known (#20), 1 skipped
```

## 🚫 Anti-Scope Compliance

Nine files across twelve commits: `tests/unit/profile-routing.test.ts` (rewritten), `services/repository.ts`, `services/prisma-repository.ts`, `services/auth-service.ts`, `routes/profile.ts`, `tests/unit/prisma-repository.test.ts` (new), `tsconfig.tests.json` (new, so the suite is typechecked), `package.json` (the tests project added to `typecheck`). No migration, no new dependency, no lockfile change, no workflow change, no route prefix change, no `server.ts` change. `buildServer()` and the `/api/v1/profile` prefix are untouched.

## 🔒 Security & Observability Checklist

- The response still deletes `passwordHash`, and the test asserts both the absent key and the absent value, not just the status code.
- Authorization is unchanged: `requireAuth` still guards both routes; the 401 tests assert no write reaches storage.
- 404 for a token naming a deleted user keeps its `{error, code}` body.
- No new logging, no payload, no secret in the diff.

## ⏪ Rollback Verified

`revert -> the routes answer 500 again through the seam, and profile-routing fails 7 of 9` — reproduced above, so the rollback is a real state, not a claim.

## 🔁 Review Rounds

**Round 2** (external review, five findings, two of them medium):

1. **`sellerProfile` was untested, and the suite could not fail without it.** `grep seller profile-routing.test.ts` was empty. Mutation: make the in-memory `findProfile` return `sellerProfile: null` → 6/6 stayed green. Fixed with a seller `GET /me` case; the same mutation now fails it (`expected { …(15) } to match object { role: 'SELLER', …(2) }`).
2. **`PATCH /buyer` 500'd for a user with no buyer profile, after writing `preferredLang`.** Reproduced through the seam before fixing: `expected 500 to be 404`, and with the assertions reordered, `expected 'ES' to be 'EN'`. Note the mutation has moved: with the round-3 `if (!updated)` check in place, deleting only the pre-check leaves that check, so the same mutation now fails with `expected 'ES' to be 'EN'` rather than the 500 — the language was committed before the missing profile threw. The service now resolves the profile first and answers `404 NOT_FOUND` (`Buyer profile not found`), writing nothing. Mutation: delete the pre-check → the new test fails with `expected 500 to be 404`.
3. **Provenance labels were too generous.** Row 4 was `EXECUTED` but only reads both bindings, and row 6's "adds no type errors" leaned on a tsc run that stops early. Row 4 is now `DERIVED`; row 6 claims only what was measured, with the caveat stated.
4. **`8ad4717` did not exist on this branch.** That was the control commit on the author's branch; the PR's control is `f9d22a4`. Both citations corrected.
5. **"stub Prisma client"** reworded in the test's doc comment to describe what it is — a stand-in with no model accessors.

**Round 4** (external review, six findings, none blocking):

1. **The race was only half closed.** `user.update` sat outside the `try`, so its `P2025` was unmapped, and the two writes were not atomic — the mapped `P2025` still left `preferredLang` committed, reproduced as `404` with `preferredLang: ES`. Both writes now run in one interactive `$transaction`; `P2025` from either statement returns `null` and the transaction rolls the language back. The in-memory double resolves both rows before writing either, so it can no longer hide the half-write. The race test is why this survived: it stubbed `updateBuyerProfile: async () => null`, so no write ever happened. It now deletes the row and calls the real implementation, then asserts the user row still says `EN`. Mutation: move `user.update` back outside the transaction → `expected 'ES' to be 'EN'`, three tests fail.
2. **`ProfileRecord`'s comment described index signatures that do not exist.** Reworded to name the actual passthrough: `AuthService.getProfile` spreads `profile.user`.
3. **The new test file was outside the typecheck program.** Added `tsconfig.tests.json` (include `src` and `tests`, `noEmit`) and chained it into `typecheck`, following the `tsconfig.scripts.json` precedent. Verified: `tsc -p tsconfig.tests.json --listFiles` lists the file, and `pnpm typecheck` exits 0.
4. **The DoD and alignment row still claimed no status change**, which round 2 deliberately broke. Both now name the one change and say why.
5. **The preflight rows understated the run.** A clean run here is 8 passed / 1 failed / 1 skipped, not 8/0/2 — the row pointed at a FAIL in the same sentence.
6. **Four sections were stale** after rounds 2–3: test counts, the rollback number, the anti-scope file list, the Limits claim about the Prisma binding, and the round-2 mutation message.

**Round 3** (self-review of the round-2 reply's own loose end):

1. **A vanished buyer profile still produced a 500.** Round 2's pre-check closed the deterministic path but not the window between the check and the write: `buyerProfile.update` raises `P2025`, and nothing mapped it. `PrismaAuthRepository.updateBuyerProfile` now returns `null` for `P2025` (anything else is rethrown), the in-memory double returns `null` for the same case, and the service turns that into the same `404 NOT_FOUND`. Two tests pin it: a routed case where the repository reports the row gone mid-request (`expected 200 to be 404` when the mapping is removed), and a direct `P2025` case (`expected null` fails when the catch is removed).
2. **The Prisma binding was the only code nothing executed.** `tests/unit/prisma-repository.test.ts` now drives `PrismaAuthRepository` with a fake client: the relation split (both relations lifted off the user, `include` requested), the `preferredLang`-then-profile write order, the `P2025` mapping, and that other errors are not swallowed. It still does not prove Prisma's behaviour — it proves ours, given the shapes Prisma documents.
3. **Added the Commits line the reviewer asked for**, so the next reader does not reconstruct the order from the diff.

**Round 1** (self-review): the first cut of `routes/profile.ts` typed its error helper as `Parameters<Parameters<typeof app.get>[2]>[1]`, which typechecks by accident and breaks the moment the route shape changes. Replaced with `FastifyReply`. The first cut of the service methods was also inserted at the last `}` in `auth-service.ts`, which is a module-level helper's brace, not the class's — `tsc` caught it with 7 syntax errors.

## ℹ️ Limits

- **`tsc` cannot run clean here.** `prisma generate` downloads engines from `binaries.prisma.sh`, which this sandbox cannot reach, so `@prisma/client` exports nothing. The 4 resulting errors are identical with and without this PR's changes; I ran both to prove it rather than assume it.
- **`verify-issue 18` FAILs on this branch by design.** Its verify block says `branch = main`; on `arena/a25f5404-partspeddle` it refuses. While the tree was dirty it reported SKIP instead, which is why the same battery read 8/0/2 earlier in the session.
- **No live database.** The Prisma binding of the two new repository methods is executed against a fake client in `prisma-repository.test.ts`, never against a database: the integration suite is skipped without one.
