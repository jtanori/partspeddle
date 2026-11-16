## 🔗 Issue

Follow-up to #26, which merged with a regression this repository's parity check catches and no earlier gate did.

Does not close any issue: no issue tracks this, and inventing one after the fix would be a record of convenience rather than a report.

## 📐 Independent Plan vs Issue Plan — Alignment Check

| Requirement                     | How this PR meets it                                                       |
| ------------------------------- | -------------------------------------------------------------------------- |
| Make `main` green again         | `check-fitment-parity` and the full `pnpm test` pass                       |
| Do not weaken the check to pass | `scripts/check-fitment-parity.mjs` is untouched; the schema conforms to it |
| Do not change behaviour         | Same table, same fields, same queries; only Prisma's column names change   |

## 🧾 Evidence Provenance

| #   | Claim                                      | Label    | Evidence                                                                                         |
| --- | ------------------------------------------ | -------- | ------------------------------------------------------------------------------------------------ |
| 1   | `main` was failing this check              | EXECUTED | `✖ LoginAttempt: @@map("login_attempts") has no CREATE TABLE in the DDL` on `197f41d`            |
| 2   | the fix clears it                          | EXECUTED | `✔ 6 fitment tables match schema.prisma exactly`                                                 |
| 3   | the whole suite is green, uncached         | EXECUTED | `turbo run test --force` → 17 successful, 17 total, 72s                                          |
| 4   | field names unchanged                      | DERIVED  | `prisma-repository.ts` sets `emailHash`, `ipAddress`, `userAgent`; mapping affected columns only |
| 5   | behaviour verified against a live database | NOT RUN  | no database in this environment; `db push` on the author's machine recreates the table           |

## ✅ Definition of Done — Checklist

- [x] Parity check passes without being modified
- [x] `pnpm test` green uncached, not from turbo cache
- [x] No application code touched
- [x] The gate that should have caught this is named below

## 🧪 Test Evidence

```
before, on main (197f41d):
  ✖ LoginAttempt: @@map("login_attempts") has no CREATE TABLE in the DDL
  1 mismatch(es) between schema.prisma and the fitment DDL

after:
  ✔ 6 fitment tables match schema.prisma exactly
  turbo run test --force → Tasks: 17 successful, 17 total
```

revert -> ✖ LoginAttempt: @@map("login_attempts") has no CREATE TABLE in the DDL

The rule is visible in the repository's own conventions: exactly six models carry `@map`/`@@map`, and they are the six tables the Rust engine reads in raw SQL. The other twenty use Prisma's naming. `LoginAttempt` now follows the majority, with a comment saying why, so the next person does not repeat this.

## 🖥 Manual Verification

`node scripts/check-fitment-parity.mjs` and `pnpm exec turbo run test --force` were run in a clean clone at `origin/main` plus this commit, not in a working tree with local edits.

## 🚫 Anti-Scope Compliance

One schema file, one comment block. No change to types, indexes, queries, or the parity script. No new dependency.

## 🔒 Security & Observability Checklist

No security surface changes: this is a naming decision on a table that stores digests of attempted addresses, and the columns are not exposed anywhere.

## ⏪ Rollback Verified

Revert the commit; the parity check fails again, which is the state on `197f41d`.

## 🔁 Review Rounds

Round 1: self-review. The original `@@map` was added in #26 citing issue #25's naming lesson — the lesson was about the fitment importer's raw SQL, not a general rule, and applying it here created drift of precisely the kind it was meant to prevent.

## ℹ️ Advisory Mode Note

CI is blocked by billing (`steps=0`). More importantly: `./scripts/preflight.sh --full-verify` does not run `pnpm test`, so a schema change can pass every gate I ran and still redden `main`. `./scripts/verify-issue.sh 18` does run it, which is why the verifier — not preflight — is the command that catches this class.
