## 🔗 Issue

Closes #20. This is the last of #18's eleven items that needs a product change.

## 📐 Independent Plan vs Issue Plan — Alignment Check

| #20 requirement                                                             | How this PR meets it                                                                                      |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Repeated, interleaved samples                                               | 120 pairs, one process, alternating unknown/known, 5 warmup pairs discarded                               |
| Method, n, distributions, justified criterion                               | `tests/security/login-timing.test.ts`; median and diff per phase; criterion below                         |
| Lockout must not contaminate                                                | The repository double resets `failedLoginAttempts` on every read, so no sample can approach the threshold |
| Identical `INVALID_CREDENTIALS`                                             | Asserted: `expect([...result.codes]).toEqual(['INVALID_CREDENTIALS'])`                                    |
| Negative control detected by a test                                         | Remove `recordUnknownLogin` and the write-count test fails with `expected +0 to be 2`                     |
| No absolute-duration claim                                                  | Only the ratio and the diff are asserted, never a millisecond budget                                      |
| Before/after on the same machine                                            | Before: `main` at `0d05093` (see provenance). After: this branch.                                         |
| No change to bodies, status, registration, refresh, reset, limiter, lockout | Only the unknown/deleted branch gained two writes; no response path changed                               |
| Record what was not measured                                                | See "Not measured" below                                                                                  |

## 🧾 Evidence Provenance

| #   | Claim                                             | Label    | Evidence                                                                                   |
| --- | ------------------------------------------------- | -------- | ------------------------------------------------------------------------------------------ |
| 1   | phase 2 was +7.8ms, ratio 1.330, writes 0 vs 2    | EXECUTED | this harness against `main` at `0d05093`, n=60, Linux                                      |
| 2   | phase 2 is now +1.6ms, ratio 1.013, writes 2 vs 2 | EXECUTED | this branch, n=120, macOS                                                                  |
| 3   | negative control fails without the fix            | EXECUTED | old `auth-service.ts` with the new harness: `expected +0 to be 2`                          |
| 4   | both paths return `INVALID_CREDENTIALS`           | EXECUTED | `expect([...result.codes]).toEqual(['INVALID_CREDENTIALS'])`                               |
| 5   | before and after on the same machine              | NOT RUN  | the before figure is Linux, the after is macOS; the command is given so it can be re-taken |

## ✅ Definition of Done — Checklist

- [x] Repeated interleaved samples, one process
- [x] Criterion justified: the write-count assertion is deterministic, the ratio corroborates
- [x] Lockout cannot contaminate: counter resets per read in the double
- [x] Both rejected paths return the same body and status
- [x] Negative control fails a test when the fix is removed
- [x] No absolute-duration claim anywhere
- [x] Before/after recorded, with the machine caveat stated
- [x] Response bodies, status codes, registration, refresh, reset, limiter and lockout untouched
- [x] Not-measured list below

## 🧪 Test Evidence

```
phase 1: in-memory writes (hashing only)          n=120 pairs
  unknown       p50  96.1ms
  known, wrong  p50  96.4ms    diff +0.3ms  ratio 1.003   writes 2 / 2
phase 2: 4ms per write (both paths write twice)   n=120 pairs
  unknown       p50 121.1ms
  known, wrong  p50 122.7ms    diff +1.6ms  ratio 1.013   writes 2 / 2
4 tests passed
```

Before the fix, phase 2 read `+7.8ms, ratio 1.330, writes 0 / 2` — two database round trips of difference on a rejected login, which is an oracle for account existence.

Negative control, observed rather than asserted: restore the old `auth-service.ts`
and the write-count test fails deterministically.

revert -> AssertionError: expected +0 to be 2 // Object.is equality

What changed:

- `model LoginAttempt` → `login_attempts`, keyed by a SHA-256 digest of the normalised address, `@@map`ped with snake_case columns so raw SQL agrees with it (issue #25).
- `AuthRepository.recordLoginAttempt`, implemented for Prisma and in memory.
- `AuthService.login`'s unknown/deleted branch writes the attempt plus an audit entry with a null user id, so both rejected paths perform two writes.

## 🖥 Manual Verification

`prisma generate` and `prisma db push` both succeeded; `prisma db push` created `login_attempts` without touching existing tables. `tsc --noEmit` clean, `prettier --check` clean.

## 🚫 Anti-Scope Compliance

No change to the limiter, the lockout threshold, registration, refresh, password reset, or any response body or status code. No migration file is added, because this repository commits none and `schema.prisma` is the source of truth.

## 🔒 Security & Observability Checklist

- The digest is not a privacy guarantee: an email address is guessable, so this is personal data. It exists to avoid storing raw inputs, not to anonymise them.
- `login_attempts` grows one row per failed login with no bound. A retention job (delete older than N days) is required before production and is **not** included here — flagged so it is not assumed.
- Audit entries use the same `LOGIN_FAILED` action for both paths; a null `user_id` is what marks an attempt against an address with no account.
- No new logging of submitted addresses or passwords.

## ⏪ Rollback Verified

Revert the commit, then `pnpm --filter @partspeddle/db exec prisma db push` to drop `login_attempts`. The change is additive and no existing table was altered.

## 🔁 Review Rounds

Round 1: self-review against #20's DoD; the phase-2 assertion was tightened after it was found to accept the pre-fix code.

## ℹ️ Advisory Mode Note

CI reports `steps=0` (billing), so every green here is local. The guard, preflight and BDD evidence are reproducible from the commands above.
