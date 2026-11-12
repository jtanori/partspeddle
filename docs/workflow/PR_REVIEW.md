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
make test
```

Then execute the issue's manual verification steps.

Comment with actual results.

## Advisory Mode

Workflow Guard warnings do not block merge. However, reviewers should treat repeated missing evidence as a quality signal.

## Review round limit

A third request-for-changes stops the review. Fill in
`docs/workflow/RETROSPECTIVE_TEMPLATE.md` instead of starting a fourth round, and
use its findings to change the issue template or a gate.
