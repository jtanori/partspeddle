## 🔗 Issue and status

References #18; depends on #20 for one DoD item. Related: #2 and #19.

**Closing decision:** does-not-close any issue. #18 stays open until the #20 timing step is green; #2 stays open by design.

**Draft.** Not merge-ready, by decision: the `#20` timing assertion is left failing rather than relaxed, so one DoD item cannot be ticked. Everything else below is measured on `55f1061` and reproducible from a clean clone.

**Head:** `55f1061`, nine commits and nineteen files past `a4a0f18`, on `arena/34eab051-partspeddle`.

## 📐 Independent Plan vs Issue Plan

#18 asks for gates that can fail: non-vacuous BDD, negative controls, evidence provenance, advisory workflow checks, and a local verifier. What this branch does, in that order:

1. A verifier (`scripts/verify-issue.sh`) that reads a machine-readable block from the issue, refuses to run without one, and now refuses to execute issue-authored commands without explicit consent or `--trust-issue-suites` after inspection.
2. A guard selftest (`scripts/guard-selftest.sh`) that executes the real `run:` blocks from the workflow against fixtures that must and must not trip, including the authentic PR #17 body.
3. A verifier selftest (`scripts/verify-issue-selftest.sh`) covering suite pass, suite fail, unrunnable suite, shell injection, missing verify block, skipped gates, and unpushed commits.
4. BDD that cannot pass vacuously: a wrapper that fails on zero scenarios, plus step definitions binding `registration`, `login`, `password_reset`, and the workflow gate scenarios.
5. CI wiring, provenance in the template, the no-close marker, the retro rule, and the label reconciliation.

**Drift, declared:** test-side only, beyond the approved seam: `services/auth-service/scripts/bdd-run.ts` resolves feature paths absolutely and refuses a path that reaches no files. It is the harness, not the service.

`#18` says this work must not change application behaviour, and the branch changes `services/auth-service/src/server.ts`, `src/routes/auth.ts`, `src/types.ts` to inject a repository. That was raised for a decision and **approved** in [comment 6870243962](https://github.com/jtanori/partspeddle/pull/21#issuecomment-6870243962) under four conditions: the no-argument `buildServer()` path keeps constructing `PrismaClient` and `PrismaAuthRepository`; injected and default paths do not diverge in status codes, semantics or authz; the seam stays revertible; and `src/routes/profile.ts:9,43,49`, which still read `app.prisma`, remain outside the approval.

## 🧾 Evidence Provenance

| Label | Means |
| --- | --- |
| `EXECUTED` | Ran, with real output below, on the head named in the row. |
| `DERIVED` | Concluded by reading code or docs. Not run. Could be wrong. |
| `NOT RUN` | Required, deliberately not done; reason given. |

| # | Claim | Label | Evidence |
| --- | --- | --- | --- |
| 1 | Guard selftest passes on `55f1061` | EXECUTED | `./scripts/guard-selftest.sh` -> `PASS 16   FAIL 0`, exit 0. |
| 2 | Those checks fail on the base guard | EXECUTED | Same selftest with only the guard reverted to `87b4129` -> 6 checks fail; restored -> `PASS 16   FAIL 0`. |
| 3 | Verifier selftest passes, and discriminates | EXECUTED | `./scripts/verify-issue-selftest.sh` -> `PASS 12   FAIL 0`. Against the pre-consent verifier (`a4a0f18`) -> `PASS 5   FAIL 7`, including `skipped gates do not print verified`. |
| 4 | The verifier runs end to end on its issue | EXECUTED | `SKIP_GATES=1 ./scripts/verify-issue.sh 18 --trust-issue-suites` -> `PASS 8   FAIL 1   SKIP 1`; the one failure is the `#20` timing suite. On macOS 24.6 the same command reports `PASS 8   FAIL 0   SKIP 2`, because the timing step clears there (row 13). Its non-zero exit in both cases is the refusal to attest under skipped gates, not a failed suite. |
| 5 | Repo formatting is clean | EXECUTED | `prettier --check '**/*.{ts,tsx,js,jsx,json,md,yml,yaml}'` -> "All matched files use Prettier code style!". |
| 6 | BDD executes and cannot pass vacuously | EXECUTED | `pnpm exec turbo run test:bdd --force` -> `18 scenarios (1 failed, 17 passed)` / `88 steps (1 failed, 87 passed)`; the vacuity control is `vitest run tests/bdd/harness.test.ts` -> `Tests 3 passed (3)`. |
| 7 | LABELS.md matches GitHub | EXECUTED | 24 documented labels, 0 missing from `gh label list --limit 200`. |
| 8 | The dependency predicate is a command and can fail | EXECUTED | `git merge-base --is-ancestor d77c125 HEAD` -> exit 0; reversed against a non-ancestor -> exit 1. |
| 9 | `feature.yml` requires issue type, falsifiability, verify block | DERIVED | All three blocks carry `required: true`. Form-level rejection is not executable offline. |
| 10 | CI invokes BDD for every package and runs both selftests | DERIVED | `ci.yml` runs `./scripts/guard-selftest.sh`, `./scripts/verify-issue-selftest.sh`, and `pnpm exec turbo run test:bdd --force`. |
| 13 | The `#20` timing step is host-dependent | EXECUTED | Linux: request takes `28.1ms`, step fails. macOS 24.6: the same step passes with no equalisation in the code on either side, and the suite reports `12 scenarios (12 passed)`. Both outcomes come from measuring wall-clock time. |
| 14 | A feature path that reaches nothing is refused, not silently skipped | EXECUTED | `../../docs/workflow/features` parsed on Linux and not on macOS, which reported `12 scenarios (12 passed)` against 18 declared. Paths now resolve from the module URL. Hiding that directory: `✖ BDD: feature path(s) reached no .feature files: …/docs/workflow/features`. Hiding every feature directory: the existing `no scenarios were parsed` guard. Harness `Tests 3 passed`. |
| 11 | CI has executed any of this | NOT RUN | Every job stops at `steps=0`: "The job was not started because recent account payments have failed or your spending limit needs to be increased." |
| 12 | lint, typecheck, unit tests, `make setup`, `make dev`, cargo, Docker | NOT RUN | Prisma engines cannot be downloaded here (`binaries.prisma.sh` TLS failure), so `pnpm build`/`typecheck` die on `TS2305`; no cargo, no Docker, no Postgres. |

## ✅ Definition of Done

Eleven items, copied from #18. Each carries a label; an unlabelled tick is the failure this issue exists to remove.

- [x] `test:bdd` fails with a non-zero exit when it parses zero scenarios. **EXECUTED** — `harness.test.ts`, three cases, `Tests 3 passed`. The same check now exists one level up: a declared feature path that reaches no files is refused too, because dropping a whole file is the same silence as dropping every file (row 14).
- [ ] All three feature files execute and are green. **NOT RUN — blocked by #20.** They bind and execute (`18 scenarios`), but `login.feature:34` asserts `>= 100ms` and the server answers in `28.1ms`. Not relaxed here. On a slower host the same step passes without any equalisation code existing, so a green run there is not evidence either: the step measures host speed, not the presence of a floor.
- [x] CI invokes `test:bdd` for every package declaring it. **DERIVED** — `turbo run test:bdd --force` runs the task in exactly the packages defining it. The negative control (break a step, watch CI fail) is **NOT RUN**: the billing block stops every job before its first step.
- [x] `feature.yml` requires Issue type and Falsifiability. **DERIVED** — `issue-type` and `falsifiability` are `required: true` (row 9).
- [x] The PR template requires a provenance label per evidence block. **DERIVED** — the template table, R1 in `PR_REVIEW.md`, and the guard now warns when a provenance row carries no evidence.
- [x] The Workflow Guard accepts a declared no-close marker. **EXECUTED** — the multi-reference no-close fixture produces no per-issue warning while the unfilled template still produces "declares neither a closing keyword". `revert ->` the no-close branch and the two fixtures stop being distinguishable.
- [x] `PR_REVIEW.md` defines the three-round retro rule and links the template. **DERIVED** — "Review round limit" at line 85.
- [x] `ISSUE_LIFECYCLE.md` Step 1 is a copy-pasteable predicate. **EXECUTED** — `merge-base --is-ancestor` at line 50, exit 0 and 1 as shown in row 8.
- [x] `LABELS.md` matches `gh label list`. **EXECUTED** — row 7.
- [x] Every new guard has a test that fails when the guard is removed. **EXECUTED** — rows 2 and 3, plus the injected-suite cases in the verifier selftest.
- [ ] `format:check`, `lint`, `typecheck`, `test`, `test:bdd`, `guard-selftest.sh`, `verify-issue.sh 18` all pass on the final head. **PARTIAL** — see rows 3, 4, 5, 6, 11, 12: `verify-issue.sh 18` reports one real failure, which is `#20`.

**Declared gaps, accepted by the maintainer:**

1. `#20` — the timing assertion stays red and unticked; `#18` stays open until it lands. Fixing it by loosening `>= 100ms` is out of bounds.
2. CI has never executed this branch (row 11), so nothing here is CI-observed.
3. `lint`, `typecheck`, and `test` cannot run in this environment (row 12); no result is claimed for them.

## 🧪 Test Evidence

    $ ./scripts/guard-selftest.sh
      PASS 16   FAIL 0                                             exit 0

    $ ./scripts/verify-issue-selftest.sh
      PASS 12   FAIL 0                                             exit 0

    $ ./scripts/verify-issue-selftest.sh <a4a0f18 verifier>
      PASS 5   FAIL 7                                              exit 1
      ✘ skipped gates do not print verified

    $ SKIP_GATES=1 ./scripts/verify-issue.sh 18 --trust-issue-suites
      PASS 8   FAIL 1   SKIP 1                                     exit 1
      ✘ the failing suite is test:bdd, on the #20 timing step only

    $ prettier --check '**/*.{ts,tsx,js,jsx,json,md,yml,yaml}'
    All matched files use Prettier code style!                      exit 0

    $ pnpm exec turbo run test:bdd --force
    18 scenarios (1 failed, 17 passed) / 88 steps (1 failed, 87 passed)
    Error: expected >= 100ms (timing equalisation), got 28.1ms      exit 1

**Negative controls.** Each guard was observed failing before it was trusted.

- Guard, base fixtures: reverting the guard to `87b4129` makes 6 of the 16 checks fail, including the fenced-quotation and per-row provenance cases. `revert ->` the revert and the selftest returns to `PASS 16 FAIL 0`.
- Verifier: against the pre-consent verifier, `PASS 5 FAIL 7`, including the skipped-gates and unpushed-commit cases. The pre-consent verifier also executed `suite = true; touch /tmp/x` and exited 0; the current one rejects shell syntax and requires `RUN` or `--trust-issue-suites`.
- BDD vacuity: `bdd-run.ts` fails when cucumber parses zero scenarios; `harness.test.ts` exercises the empty-feature and working fixtures.

## 🖥 Manual Verification

**NOT RUN.** No screenshots, curl transcripts, psql output, or browser checks. The harness injects requests into the Fastify server and proves neither gateway reachability (#19) nor production integration. Docker, Postgres, cargo, `make setup`, and `make dev` were not run here.

## 🚫 Anti-Scope Compliance

- [x] `src/**` drift is declared and approved, not assumed compliant — comment `6870243962`, with conditions.
- [x] No issue is designated for automatic closure; the closing decision is explicit.
- [x] `#20` is untouched: the assertion is left failing rather than weakened.
- [x] `profile.ts:9,43,49` still read `app.prisma` under the BDD stub; that is outside the approval and needs its own issue.

## 🔒 Security

- [x] No secrets: scanning the diff for `sk_live`, `ghp_`, `AKIA`, `-----BEGIN`, `xox[baprs]-` returns only `.env.example`'s placeholder and test fixtures.
- [x] Issue-authored commands are no longer shell-interpreted: an allowlist rejects metacharacters, arguments are executed directly, and consent is required.
- [ ] Production integration and structured-log review remain NOT RUN.

## ⏪ Rollback

**NOT RUN, still textually valid.** `git revert` restores templates, docs, and the guard; removing `test:bdd` from `turbo.json` and `ci.yml` makes the additive steps inert. Round counter: three `COMMENTED` reviews; `--request-changes` is unavailable on a self-authored PR. The `PR_REVIEW.md` third-round trigger is met, and `RETROSPECTIVE_TEMPLATE.md` should be opened before a fourth round.

## ℹ️ Advisory mode

Workflow Guard is advisory and no warning was silenced to produce this body. Hazards outstanding: `ALLOW_SWITCH=1` can switch branches under a reviewer; `feature.yml` still applies `status:ready` on filing; `profile.ts` is unowned; the `#20` step is green or red depending on host speed, which makes it a coin flip rather than a gate; and the branch has two authors on the body, which is why `scripts/pr-body-check.sh` exists — it replays this body against the guard and exits non-zero on warnings.
