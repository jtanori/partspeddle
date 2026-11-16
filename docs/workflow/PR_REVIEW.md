# PR Review Workflow

Review is advisory but rigorous. The goal is to catch incomplete, disconnected, or unsafe work before merge.

## Pass 1 — Spec Compliance

Check:

- [ ] PR closes a real, well-specified issue.
- [ ] Issue dependencies were satisfied.
- [ ] Independent Plan and Alignment Check are present.
- [ ] DoD checklist is complete and evidenced.
- [ ] Anti-Scope was respected.
- [ ] Bulk PR rule was followed if multiple issues are closed.

If evidence is missing, add `needs:evidence` and request changes or document a human override.

## Pass 2 — End-to-End Wiring

Check that the feature is actually connected:

- [ ] server entrypoints exist,
- [ ] routes are registered,
- [ ] gateway routes work,
- [ ] DB schema/migrations align,
- [ ] Rust engines compile and are reachable,
- [ ] Typesense/S3/Redis integrations are real where required,
- [ ] frontend calls hit the gateway,
- [ ] authn/authz are enforced,
- [ ] env vars are documented,
- [ ] Docker/build paths are valid.

Reject "unit-test-only" implementations for issues that require runtime behavior.

## Pass 3 — Code Quality and Architecture

Check:

- [ ] ADR alignment.
- [ ] Rust for performance-critical engines; TS/Node/Next.js for app services and UI.
- [ ] No duplicate helpers replacing real integration.
- [ ] Error handling is typed and actionable.
- [ ] Tests cover happy path, error path, and edge cases.
- [ ] Observability is present.

## Pass 4 — Security and Operations

Check:

- [ ] No secrets or hardcoded production fallbacks.
- [ ] Argon2id for passwords.
- [ ] SHA-256 hashes for refresh/reset tokens.
- [ ] HTS 8421.39 and 8708.95 hard blocks.
- [ ] Chat censorship mandatory/fail-closed where required.
- [ ] Border scanner endpoint authenticated/fail-closed.
- [ ] Stripe escrow only releases after valid border scan.
- [ ] Rollback plan remains valid.

## Pass 5 — Run It Locally

Reviewer should pull the branch and run:

```bash
make setup
make dev
pnpm test
pnpm exec turbo run test:bdd --force
./scripts/guard-selftest.sh
./scripts/pr-body-check.sh
./scripts/verify-issue.sh <issue>
```

`pr-body-check.sh` replays the guard against the PR body itself and exits
non-zero on any warning. Run it before requesting review: a body that the guard
would warn about is a Pass 1 failure, and it is the one gate the author can
check without the reviewer.

`preflight.sh` runs the whole battery in one pass — formatting, both selftests,
the body check, bash 3.2 portability, the BDD suite and `verify-issue.sh <issue>`
— and prints a single table. It reports the `#20` timing failure as KNOWN rather
than PASS, and exits non-zero on anything else.

Before approving issue suites, inspect their complete commands and the issue's
edit history. They can execute arbitrary programs; the verifier does not sandbox
them. The script requires an explicit `RUN` approval (or the noninteractive
`--trust-issue-suites` flag after the same review).

Then execute the issue's manual verification steps.

Comment with actual results.

## Advisory Mode

Workflow Guard warnings do not block merge. However, reviewers should treat repeated missing evidence as a quality signal.

## Review round limit

A third request-for-changes stops the review. Fill in
`docs/workflow/RETROSPECTIVE_TEMPLATE.md` instead of starting a fourth round, and
use its findings to change the issue template or a gate.

## Evidence rules (R1–R4)

**R1 — Provenance.** Every evidence block is labelled `EXECUTED`, `DERIVED` or
`NOT RUN`. A reviewer must be able to tell, without asking, whether the author
ran the thing.

**R2 — Discriminating power.** Evidence must be able to come out the other way.
For each fix, the reviewer asks: _what output would this have produced if the
fix were absent?_ If the answer is "the same output", the evidence discriminates
nothing.

**R3 — Reachability.** Claims about endpoints or screens must state how they were
reached (URL, click path, command). A unit-tested handler does not prove the
route is mounted — see Issue #19.

**R4 — Guards self-test.** A guard, check or grep must be shown failing on input
that should trip it. `scripts/guard-selftest.sh` exists for this reason, and its
fixtures must include real historical inputs (e.g. the PR #17 body), not only
synthetic ones that the author wrote to match their own regex.
