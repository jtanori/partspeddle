# Promotion review — #18 and #20

What exists, what is left, and the shortest honest path to merge. Every claim
names where it was measured; nothing here is inferred from a green check.

Branch of record for this review: `arena/34eab051-partspeddle` (PR #21, draft,
head `55f1061` upstream) plus the delivery files on `arena/a25f5404-partspeddle`
(`9e9f481`, now superseded by the ratio-criterion commit).

---

## 1. What is already there

| Item                                           | State                                                                                                  | Measured where      |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ------------------- |
| Workflow guard + its selftest                  | `PASS 16 FAIL 0`, and 6 checks fail against the pre-fix guard                                          | macOS 3.2 and Linux |
| Verifier + its selftest                        | `PASS 12 FAIL 0`; `PASS 5 FAIL 7` against the pre-consent verifier                                     | Linux               |
| Verifier refuses to attest under skipped gates | `--full-verify` on your Mac: `PASS 12 FAIL 0 SKIP 1, suites green, not attested`                       | macOS               |
| PR body checkable                              | `pr-body-check` replays the guard's own block; 0 warnings on the posted body, 2 on the one it replaced | both                |
| Preflight battery                              | 10 rows green, `CI` the only skip                                                                      | macOS 24.6          |
| BDD bound and non-vacuous                      | `18 scenarios (18 passed)`                                                                             | macOS               |
| BDD cannot silently drop a feature file        | absolute path resolution + refusal when a path reaches nothing; `18 parsed, 18 declared`               | macOS after fix     |
| `buildServer` seam                             | approved in comment `6870243962`, with four conditions                                                 | PR #21              |
| `#20` measurement harness                      | n=60 interleaved pairs, distributions, negative control; ratio criterion                               | Linux and macOS     |
| `#20` negative control                         | dummy verification removed: ratios 2,722 / 2,366, two tests fail; restored: 0.974 / 1.302, three pass  | Linux               |

## 2. What is left

### Blocking the #18 merge

1. **The delivery files are not on the PR branch.** `preflight.sh`,
   `pr-body-check.sh`, the `mapfile` fix, the BDD path fix and the body live on
   `arena/a25f5404-partspeddle`. Until they are committed to
   `arena/34eab051-partspeddle`, PR #21 does not contain the gates its body
   claims.
2. **CI has never run** — all four jobs stop at `steps=0` on the billing block.
   Nothing in this review is CI-observed, and the merge message must say so.
3. **The body is a draft** and its DoD has one permanent red item until #20
   lands.

### Blocking #20

4. **The database is broken on your machine** — `Role "postgres" does not exist`
   (compose creates `pp_user`), and `_prisma_migrations` was dropped at 07:04,
   so `listings` is missing.
5. **The product change is unwritten** — the second write for the unknown path
   (approved: option 2), which needs a migration and a real before/after table.
6. **#20 has no branch and no PR**, and its verify block still says
   `branch = main`.
7. **DoD item 5 is drafted but not recorded** — what was not measured.

### Not blocking, still owed

8. **`profile.ts:9,43,49`** still reads `app.prisma`; outside the seam approval,
   still has no issue.
9. **Deployment-level timing** — deferred (see §5).

## 3. Order of operations

The dependency that decides the order: **#20's BDD half needs #21 merged**, and
**#18 needs #20 landed**. So #21 first, then #20, then the small follow-up that
closes #18.

### Step 1 — put the delivery on the PR branch and merge #21

```bash
git switch arena/34eab051-partspeddle
git fetch -q origin arena/a25f5404-partspeddle
git checkout FETCH_HEAD -- scripts docs .prettierignore services/auth-service/scripts/bdd-run.ts \
    services/auth-service/tests/security/login-timing.test.ts
git commit -m "fix(workflow): preflight, body gate, portable verifier, absolute BDD paths (#18)"
git push origin arena/34eab051-partspeddle
./scripts/preflight.sh --full-verify
```

Merge with `does-not-close` intact. #18 stays open, #20 stays open, #2 stays
open. Merge commit message should carry the three declarations: CI never ran;
`#20` item is red; the seam was approved as an exception.

### Step 2 — repair the database, non-destructively

```bash
grep -n DATABASE_URL .env || cp .env.example .env        # must be pp_user:pp_pass
docker compose exec postgres psql -U pp_user -d partspeddle -c '\dt'
docker compose exec postgres psql -U pp_user -d partspeddle -c 'select count(*) from _prisma_migrations;'
```

Empty schema or missing ledger → `pnpm --filter @partspeddle/db migrate:deploy`.
Missing `partspeddle_test` → `CREATE DATABASE partspeddle_test` as `pp_user`.
Only if the volume is genuinely corrupt: `docker compose down -v && make setup`.

Consistency check, which is what you asked about: after `migrate:deploy`, `\dt`
must list `listings`, `users`, `audit_logs` and `_prisma_migrations`. If it does,
the volume is fine and no wipe is needed.

### Step 3 — cut #20 from the merged main

```bash
git switch main && git pull
git switch -c fix/20-login-timing
```

Then, in order:

1. `TIMING_PAIRS=120 pnpm --filter @partspeddle/auth-service exec vitest run \
tests/security/login-timing.test.ts` — record the table, with the machine
   otherwise idle. Your first run took 86s with a p50 of 184ms against my 21.6ms,
   so the host was contended; the ratio criterion survives that, but a clean run
   is better evidence.
2. Implement the second write: a `login_attempts` row keyed by email (plus an
   audit entry with a null user id) on the unknown path, so both paths perform
   two writes. Migration included; **before/after latency table on the same
   machine** is #20 DoD item 4.
3. Re-run the harness: phase 2 should go from `+7.8ms / ratio 1.30` to ~0.
4. Update #20's verify block from `branch = main` to `branch = fix/20-login-timing`.
5. Open the PR; paste phase 1, phase 2 before, phase 2 after, the negative
   control, and the not-measured list.

### Step 4 — close #18

After #20 merges, on `main`:

- `login.feature:34` — delete `And the response time should be at least 100ms`.
- `auth.steps.ts:301-307` — replace the floor step with the ratio comparison
  used by the harness (n ≥ 60, `|ratio − 1| ≤ 0.25`).
- Tick #18's second DoD item, close #18, and note that #21 did not close it.

### Step 5 — the two follow-up issues

- `profile.ts` under the BDD stub (`app.prisma` on the injected path).
- Deployment-level login timing, blocked on a staging environment.

## 4. What would make this wrong

- **A green preflight is not CI.** Ten local rows on one Mac do not substitute
  for the four GitHub jobs that never started.
- **A ratio is a gate, an absolute millisecond count is not.** Your run proved
  it: +11.2ms failed a 5ms bound at ratio 1.061, while +0.1ms passed at ratio
  1.003 on a machine 9× faster.
- **#20's harness measures the service, not the deployment.** No network, TLS,
  pool contention, cold start, or concurrent load.
- **The seam is an exception, not a precedent.** `profile.ts` shows what happens
  when an exception is assumed instead of declared.

## 5. Staging, deferred

Yes, deferring is correct. With no staging environment, deployment-level timing
cannot be measured, and #20's DoD requires it to be _recorded as not measured_,
not approximated. The follow-up issue should carry:

- [ ] Measure both paths against staging with the same interleaved design.
- [ ] Record p50/p90 and the ratio, plus network RTT so the components separate.
- [ ] Repeat under light concurrent load.
- [ ] Compare against the in-process numbers and explain any gap.
- [ ] Keep it a manual, documented run — never a CI gate.

## 6. Merge checklist for #21

- [ ] Delivery files committed to `arena/34eab051-partspeddle`.
- [ ] `./scripts/preflight.sh --full-verify` → no FAIL rows.
- [ ] Body re-checked: `./scripts/pr-body-check.sh` → 0 warnings.
- [ ] Merge message declares: CI never ran; #20 item red; seam approved as exception.
- [ ] `does-not-close` present; no closing keyword anywhere in the body.
- [ ] #18 and #20 left open.
