# AGENTS.md — PartsPeddle Coding Agent Contract

This file is the primary behavioral contract for AI coding agents working in this repository.

## Mode: Advisory, Not Blocking

The Workflow Guard CI emits warnings but does not block merges.
Do not treat warnings as build failures.
Do not silence them either.
If a workflow section is intentionally skipped, explain why in the issue or PR.

## Mandatory Reading Order

Before writing code, read:

1. `AGENTS.md`
2. `CONTRIBUTING.md`
3. `.github/ISSUE_TEMPLATE/feature.yml`
4. `.github/pull_request_template.md`
5. `docs/workflow/ISSUE_LIFECYCLE.md`
6. `docs/workflow/PR_REVIEW.md`
7. `docs/workflow/MILESTONE_TEMPLATE.md`
8. The full issue body.
9. Linked ADRs, evidence, and related PRs.
10. The actual codebase paths affected.

## Core Behavioral Rules

### 1. Check prerequisites and dependencies first

Do not start if blocking issues are open.
Add `blocked:deps`, comment with the blocker, and stop.

### 2. Ingest issue context

Post or record a `## Context Summary` proving comprehension.

### 3. Produce an independent plan

Investigate the codebase. Do not blindly follow the issue's Planned Changes.
Post or record `## Independent Plan`.

### 4. Verify alignment

Compare independent plan with issue plan.

- Trivial drift: proceed and document.
- Moderate drift: proceed only with explicit comment.
- Severe drift: stop, post `## Drift Report`, and wait for discussion.

### 5. Amend issues when reality differs

If the issue is wrong, stale, underspecified, or taxonomically incorrect:

- Comment first.
- Amend the issue.
- Add `amended` when the issue is updated with defect reports from a previous
  pass. It records the amendment; it does not mean the revised issue is ready or
  verified.

### 6. Ship end-to-end behavior

Do not satisfy an issue by adding pure helper functions when the issue requires runtime wiring.

Examples of incomplete work:

- A TypeScript NHTSA helper when the issue requires a Rust ingestion binary.
- A search query builder with no Typesense collection, indexing, HTTP route, or event logging.
- A payment split calculator with no Stripe webhook, no order state transition, and no authenticated border scan endpoint.
- A chat censor helper with no Socket.io auth and no mandatory censor-engine path.
- A React dashboard with no Tailwind config, no live data, and no working API calls.
- A Rust engine that cannot compile.

### 7. Do not over-close issues

Do not use one bulk PR with `Closes #1, #2, ...` unless each issue has:

- its own DoD checklist,
- its own test evidence,
- its own manual verification,
- its own anti-scope compliance,
- its own completeness note.

If evidence is missing, do not close those issues.

### 8. Evidence is required

"Tests pass" is not evidence.
Paste command output, curl transcripts, DB counts, screenshots, logs, and manual smoke-test results.

### 9. Respect architecture

- Rust: fitment, VIN, censor, shipping, pricing, image, search, trust, and other CPU/performance-critical engines.
- TypeScript/Node: application services.
- Next.js: web UI.
- HTTP/JSON + OpenAPI, not gRPC.
- Axum + SQLx in Rust, not Diesel/Actix.
- Argon2id password hashing.
- SHA-256 hashes for refresh/reset tokens.
- HTS 8421.39 and 8708.95 hard block.
- Chat censorship live from day 1.
- EN/ES from day 1.
- Stripe Connect Separate Charges and Transfers.
- Border scan at San Ysidro releases escrow.
- Rollout: Tijuana, Mexicali, San Luis, Puerto Peñasco, Nogales.
- Platform fee default 12–15%, negotiable per seller tier.

### 10. Git safety

- Use standard commits.
- Do not amend or force-push `main` when open PRs/branches exist.
- Prefer PRs for reviewable work.
- Do not rewrite shared history.
- A handover must carry its own state: fetch the ref, name the branch, cite full
  SHAs, in one command — and run it against the target ref before sending it.
  See `L-0002`.

## Definition of Done for Agents

Before opening a PR:

- [ ] Dependencies checked.
- [ ] Context summary recorded.
- [ ] Independent plan recorded.
- [ ] Alignment/drift recorded.
- [ ] Issue amended if needed.
- [ ] Runtime wiring completed.
- [ ] Tests implemented and run.
- [ ] Typecheck/lint/build run for touched TS.
- [ ] `cargo check --workspace` run for touched Rust.
- [ ] Manual verification performed.
- [ ] Security checklist completed.
- [ ] Observability checked.
- [ ] Rollback plan checked.
- [ ] PR template completed with evidence.

## 11. Evidence must be labelled

Every block of evidence is `EXECUTED` (you ran it, this commit), `DERIVED` (you
read code and concluded), or `NOT RUN` (required, deliberately skipped, with a
reason). Unlabelled evidence is read as EXECUTED by everyone downstream,
including you in six weeks.

A citation is evidence only if it resolves: a SHA in a document must exist on the
branch that document ships on. `L-0001`, guarded by `scripts/pr-body-check.sh`.

## 12. Every fix carries a negative control

Show the test failing when the fix is reverted. A test never observed failing is
a hypothesis. Reverting must be observable: disable the guard, delete the
condition, restore the old branch — and paste both outputs.

A test that stubs the method under test cannot fail. `L-0003` records two review
rounds lost to exactly that.

## 13. A commit's parent is state, not a given

`HEAD` is whatever the last reset left behind, and `git commit` inherits it without
saying so. After any environment reset, run `git log --oneline -1` and compare it
with the remote tip before committing. If the tree is current and `HEAD` is not, keep
the files and move `HEAD`: `git stash push -u`, `git reset --hard <upstream>`,
`git stash pop`. Do not run the reset on its own — it deletes the staged files you are
trying to rescue, which is the one thing this advice exists to prevent.

`L-0005`, guarded by `.githooks/pre-commit`: a commit whose tree drops files the
upstream still has is refused, unless the branch meant to drop them — visible against
`HEAD`, or in an earlier commit since it diverged from the upstream. `ALLOW_DELETE=1`
for the deliberate ones.

## Lessons

`docs/LESSONS.md` records the mistakes that produced these rules, the mechanism
behind each, and the guard that now catches it. When a rule here changes, say
which lesson it answers; when a new mistake costs a review round, add an entry in
the PR that fixes it and wire the rule to it.

| Lesson   | Answer it drove                                                         |
| -------- | ----------------------------------------------------------------------- |
| `L-0001` | rule 11 — a citation must resolve on the branch that ships the document |
| `L-0002` | rule 10 — a handover must carry its own state                           |
| `L-0003` | rule 12 — a test that cannot fail is not a negative control             |
| `L-0005` | rule 13 — a commit's parent is state, not a given                       |

`scripts/lessons-check.sh` fails when an entry is missing a field, names a guard
that does not exist, or is absent from the Unmechanized list it belongs to.

## Human Override

A human may explicitly override parts of this workflow.
When that happens, document the override in the issue or PR.
