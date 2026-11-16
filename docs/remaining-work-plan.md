# Remaining work — full plan

Companion to `docs/promotion-review-18-20.md` (state and evidence). This file is
the task list: what, who, what it waits on, and how it is known to be done.

Agent capability boundary, since it shapes the plan: the agent can write files,
push to `arena/a25f5404-partspeddle`, comment on PRs and edit PR bodies. It
**cannot** push to `arena/34eab051-partspeddle`, create issues (`createIssue`
is denied), merge, or run Docker/Postgres. Everything in that list is shipped as
a script for a locally authenticated shell.

## Critical path

```
T1 file follow-up issues ──────────────┐
T2 land delivery on PR branch ─────────┼──► T3 merge PR #21 ──► T5 cut #20 branch
T4 repair local database ──────────────┘                        │
                                                                ▼
                                            T6 second write + migration (needs T4)
                                                                ▼
                                            T7 #20 PR merged ──► T8 close #18
                                                                ▼
                                            T9 staging timing (blocked, future)
```

T1, T2 and T4 are independent and can run in any order. T6 needs T4 because the
migration has to be applied somewhere real; T5 needs T3 because #20's BDD half
lives in the code #21 brings.

## A. Land PR #21

### T1 — File the two follow-up issues

```bash
./scripts/file-followup-issues.sh --dry-run   # shows what it would create
./scripts/file-followup-issues.sh
```

- Bodies: `docs/issues/profile-prisma-drift.md`, `docs/issues/deployment-login-timing.md`.
- Idempotent: an issue whose exact title exists is skipped.
- **Done when:** two issue URLs are printed and both carry the `P2-medium` label
  and a `verify` block.

### T2 — Put the delivery on the PR branch

```bash
./scripts/land-pr21.sh --dry-run   # shows the diff it would apply
./scripts/land-pr21.sh             # apply, verify, commit, push
```

- Takes `scripts docs .prettierignore services/auth-service/scripts/bdd-run.ts services/auth-service/tests/security/login-timing.test.ts` from the delivery branch.
- Refuses on a dirty tree; backs up a local branch that differs from origin.
- Runs `./scripts/preflight.sh --full-verify` and **does not push** if any row fails.
- **Done when:** the push is accepted and preflight printed `✔ all gates pass`.

### T3 — Merge PR #21

```bash
./scripts/land-pr21.sh --merge
# or: gh pr ready 21 && gh pr merge 21 --merge
```

- Merge, not squash: the nine commits carry their own evidence.
- The PR body declares `does-not-close`, so #18 and #20 stay open.
- **Done when:** PR #21 shows `MERGED` and #18/#20/#2 are still open.
- Merge commit must repeat the three declarations: CI never ran; the `#20` DoD
  item is red; the seam is an approved exception.

## B. Environment

### T4 — Repair the local database

```bash
./scripts/repair-db.sh             # read-only: container, schema, ledger, test db
./scripts/repair-db.sh --apply     # create partspeddle_test, prisma migrate deploy
```

- Default is non-destructive; nothing in the script removes a volume.
- `--apply` runs `migrate:deploy`, never `migrate dev` (which would create a
  migration instead of applying existing ones).
- **Done when:** the second `\dt` lists `listings` and `_prisma_migrations`, and
  `partspeddle_test` exists.

## C. Issue #20

### T5 — Cut the branch from the merged main

```bash
git switch main && git pull
git switch -c fix/20-login-timing
TIMING_PAIRS=120 pnpm --filter @partspeddle/auth-service exec vitest run tests/security/login-timing.test.ts
```

- Run on an idle machine: the earlier macOS run had p50 184ms against 21.6ms on
  Linux, i.e. a contended host. The ratio criterion survives that, but the
  numbers are better evidence on a quiet one.
- **Done when:** phase 1 and phase 2 tables are pasted into the issue.

### T6 — Implement the second write (approved: option 2)

- Add `login_attempts` (email, ip, created_at) and write a row on the unknown /
  deleted-user path; add an audit entry with a null user id there too.
- Both paths then perform exactly two writes: known = `updateUser` + audit,
  unknown = attempt + audit.
- Migration included. **Before/after latency on the same machine** is #20 DoD
  item 4 — not optional.
- Must not change: response bodies, status codes, registration, refresh,
  password reset, rate limiting, lockout.
- **Done when:** phase 2 records drop from `+7.8ms / ratio 1.30` to ~0, and the
  before/after table is in the PR.

### T7 — #20 PR

- Update the issue's verify block: `branch = fix/20-login-timing`.
- Body carries: phase 1, phase 2 before, phase 2 after, the negative control
  (ratios 2,722 / 2,366, two tests fail), and the not-measured list.
- **Done when:** merged with all five DoD items evidenced.

## D. Close #18

### T8 — Replace the floor with the comparison

On the merged main:

- `services/auth-service/tests/bdd/features/login.feature:34` — remove
  `And the response time should be at least 100ms`.
- `services/auth-service/tests/bdd/steps/auth.steps.ts:301-307` — replace the
  floor step with the ratio comparison (n ≥ 60, `|ratio − 1| ≤ 0.25`).
- Tick #18's second DoD item; close #18; note that #21 did not close it.

**Done when:** #18 is closed with all eleven items labelled `EXECUTED`,
`DERIVED` or `NOT RUN`.

## E. Deferred

### T9 — Deployment-level timing

Filed by T1. Blocked on a staging environment that does not exist. #20 records
the gap as not measured, which is what its DoD requires. Keep it a manual run;
never a CI gate.

### T10 — CI billing

All four jobs stop at `steps=0`. Until billing is resolved, every green in this
plan is local, and the merge message must say so. Nothing in the code can fix
this.

## What is deliberately not planned

- Squashing PR #21 (it would fold nine evidenced commits into one unreadable one).
- Lowering `>= 100ms` to make a host pass (it measures the host, not the code).
- `docker compose down -v` as a first move (it deletes local data; `repair-db.sh`
  fixes the common cases without it).
- Any claim about production timing before T9.
