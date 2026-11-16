## 🔗 Issue

Companion to #20, salvaged from #22. The timing harness in `tests/security/login-timing.test.ts` proves the two failure paths _cost_ the same; nothing in the repository proves _why_.

Does not close any issue: #20 is closed and this adds evidence rather than behaviour.

## 📐 Independent Plan vs Issue Plan — Alignment Check

| #20 requirement                     | How this PR meets it                                                                                                  |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Identical rejection for both paths  | Asserted deterministically, comparing code, message and status                                                        |
| Negative control detected by a test | Two controls: the dummy verification removed, and the dummy hash replaced with a cheap string — both observed failing |
| No product change                   | Test only; no file under `src/` is touched                                                                            |
| Record what was not measured        | This is not a timing test; it makes no duration claim at all                                                          |

## 🧾 Evidence Provenance

| #   | Claim                                                                 | Label    | Evidence                                                              |
| --- | --------------------------------------------------------------------- | -------- | --------------------------------------------------------------------- |
| 1   | the suite passes on `main`                                            | EXECUTED | fresh clone of `main`, `7 tests` passed                               |
| 2   | it fails when the dummy verification is removed                       | EXECUTED | `expected "verifyPassword" to be called 1 times, but got 0 times`     |
| 3   | it fails when the dummy hash is made cheap                            | EXECUTED | `expected '' to match /^argon2id\$v=19\$m=\d+,t=\d+,p=\d+$/`          |
| 4   | types and formatting                                                  | EXECUTED | `tsc --noEmit` rc=0, `prettier --check` clean                         |
| 5   | that the dummy hash costs the same as a real one, in wall-clock terms | NOT RUN  | this asserts parameters, not duration; the timing harness covers cost |

## ✅ Definition of Done — Checklist

- [x] Deterministic: no clock, no sampling, no flakiness
- [x] Both negative controls observed failing
- [x] No new dependency — the real `hashPassword` from `@partspeddle/auth` supplies the comparison hash
- [x] The protection it guards cannot be removed silently

## 🧪 Test Evidence

```
✓ tests/unit/login-enumeration-resistance.test.ts (7 tests) 1123ms

control 1 — dummy verification removed:
  → expected "verifyPassword" to be called 1 times, but got 0 times
  Tests  2 failed | 5 passed (7)

control 2 — DUMMY_HASH := 'not-a-real-hash':
  → expected '' to match /^argon2id\$v=19\$m=\d+,t=\d+,p=\d+$/
  → expected '' to be 'argon2id$v=19$m=19456,t=2,p=1'
  Tests  2 failed | 5 passed (7)
```

revert -> expected "verifyPassword" to be called 1 times, but got 0 times

Why this is worth a test of its own: `DUMMY_HASH` is a literal. Replace it with a cheap string, or delete the `verifyPassword(DUMMY_HASH, …)` call, and the unknown-address path becomes fast again. Every existing timing assertion still passes — they compare two paths that are now padded by the floor — while the enumeration signal is back. This test asserts the mechanism, not the symptom:

- exactly one verification per attempt on each path,
- the unknown path's hash is not the stored hash and is not the submitted password,
- its cost parameters equal those of a hash produced right now,
- it does not verify the submitted password, and does not verify the correct one either,
- both failures are audited, and only the known-address one carries a user id,
- the unknown attempt leaves the known account untouched.

## 🖥 Manual Verification

Run against a fresh clone of `main` with `pnpm install --frozen-lockfile`, not a working tree with local edits. The 2600 ms of setup is real Argon2 work, which is the point: the spy wraps the real implementation rather than replacing it, so a passing test cannot mean the hashing was stubbed away.

## 🚫 Anti-Scope Compliance

One new test file. No `src/` change, no dependency added, no lockfile change. This is also why #22 was not merged for it: that branch carried the same idea plus a `package.json` that reverts `test:bdd` to `cucumber-js`, which would undo the zero-scenario guard from #18.

## 🔒 Security & Observability Checklist

- The test stores no real credentials: the password literals are obvious fakes and the hashes are generated per run.
- It asserts the audit rows distinguish an unknown-address failure (null user id) from a known one, which is the property an incident review would rely on.

## ⏪ Rollback Verified

Revert the commit; the file is additive and nothing imports it.

## 🔁 Review Rounds

Round 1: self-review against #22's original assertions. Dropped its `@node-rs/argon2` dependency and its `DUMMY_HASH` export — the export would have widened the production surface for a test's convenience, and the parameter comparison does not need it.

## ℹ️ Advisory Mode Note

CI is blocked by billing (`steps=0`), so this is local evidence. It is picked up by `pnpm test`, which is a gate in `verify-issue.sh` but not in `preflight.sh` — the gap that let the #26 schema regression reach `main`.
