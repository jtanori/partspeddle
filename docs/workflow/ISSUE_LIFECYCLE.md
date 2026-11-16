# PartsPeddle Issue Lifecycle

This repository uses **advisory process governance**.

That means:

- CI workflow guards emit warnings, not hard failures.
- Humans may override process when necessary.
- Agents are still expected to follow this lifecycle as a behavioral contract.
- If a step is intentionally skipped, the issue or PR must say why.

## Status Labels

Recommended labels:

- `status:spec` — issue is being specified.
- `status:ready` — issue has passed the readiness gate and can be picked up.
- `status:in-progress` — work is active.
- `status:in-review` — PR is open.
- `status:merged` — PR merged.
- `status:verified` — verified after merge/staging.
- `blocked:spec` — issue lacks required context.
- `blocked:deps` — dependencies are not complete.
- `drift:trivial` — minor plan drift resolved by the agent.
- `drift:severe` — architecture/scope/security drift requiring discussion.
- `needs:evidence` — PR or issue lacks proof.
- `amended` — issue was amended after discovery.

## Definition of Ready

An issue is ready only when:

1. Goals, Features, Constraints, Dependencies, Evidence, Planned Changes, DoD, Testing, Anti-Scope, and Rollback are present.
2. Blocking dependencies are merged/verified.
3. Required environment/data/secrets are identified.
4. Priority and milestone are assigned.
5. The expected runtime surface is clear: service, engine, DB, UI, CLI, migration, config, docs.

## The 11-Step Workflow

### Step 1 — Check Prerequisites and Dependencies

Before writing code:

- Read the Dependencies section.
  Do not trust issue state. Prove the dependency is in your branch's history:

```bash
git fetch origin
git merge-base --is-ancestor <dependency-merge-sha> HEAD && echo "dependency SATISFIED" || echo "dependency MISSING"
```

Negative control (do this once, and re-do it whenever you change the check):
a nonexistent SHA exits **128** ("no such object"), which is _not_ the same as
"not an ancestor" (exit **1**). Build a real non-ancestor with
`git commit-tree $(git rev-parse HEAD^{tree}) -p HEAD -m control`.

- Verify migrations, services, env vars, and sample data exist.
- If blocked, add `blocked:deps`, comment `Blocked by #N`, and stop.

### Step 2 — Ingest Issue Context

Read the entire issue, linked ADRs, evidence, external docs, and related PRs.

Post a comment titled `## Context Summary` with a 3–5 sentence summary proving comprehension.

### Step 3 — Independent Planning

Investigate the codebase without blindly trusting the issue's Planned Changes.

Post a comment titled `## Independent Plan` containing:

- Files to touch.
- Existing abstractions to reuse.
- Runtime wiring required.
- Tests to add.
- Risks.
- Any assumptions.

### Step 4 — Verify Plan Alignment

Compare the independent plan to the issue's Planned Changes.

Classify drift:

| Drift    | Examples                                                                                   | Action                             |
| -------- | ------------------------------------------------------------------------------------------ | ---------------------------------- |
| Trivial  | filename, helper naming, local refactor                                                    | proceed, note in PR                |
| Moderate | extra migration, service boundary clarification                                            | proceed only with explicit comment |
| Severe   | architecture change, security rule change, replacing Rust with TS, skipping runtime wiring | stop and discuss                   |

### Step 5 — Execute If Aligned

Implement using:

- Goals.
- Feature List.
- Constraints.
- Anti-Scope.
- DoD.
- Testing Requirements.

### Step 6 — Escalate If Misaligned

Post a `## Drift Report` comment with:

- What the issue says.
- What the codebase requires.
- Why the drift matters.
- Proposed amended plan.
- Risk of proceeding.

Do not continue severe drift without resolution.

### Step 7 — Amend Issue When Needed

Amend the issue when:

- Taxonomy was wrong.
- Planned Changes are stale.
- Dependencies changed.
- Acceptance criteria were missing.
- Runtime evidence contradicts the original plan.

Preserve history by commenting before editing. Add `amended`.

### Step 8 — Execute Plan

Write code and tests. Prefer failing tests first where practical.

Commit with issue references:

`feat(scope): short description (#N)`

### Step 9 — Verify Completeness

Run every DoD item and produce evidence:

- test output,
- typecheck/lint/build output,
- cargo check/test output when Rust is touched,
- `curl`/Socket.io/browser evidence,
- DB row counts,
- screenshots,
- logs.

Do not self-certify with "looks good".

### Step 10 — Open PR

Use `.github/pull_request_template.md`.

Attach evidence. Link the issue. Document drift and skipped advisory warnings.

### Step 11 — PR Review Workflow

See `docs/workflow/PR_REVIEW.md`.

## Bulk PR Rule

A PR must not close many issues with a single `Closes #1, #2, ...` list unless it contains:

- per-issue DoD checklist,
- per-issue test evidence,
- per-issue manual verification,
- per-issue anti-scope compliance,
- explicit note that all issues were independently verified.

This prevents marking large backlogs "done" while core paths remain stubbed.

## Machine-readable definition of done

Each issue carries a `<!-- verify -->` block naming the branch and the exact
commands that must pass. `scripts/verify-issue.sh <issue>` reads it, verifies or
fast-forwards the branch, runs the standard gates, then runs the issue suites
only after explicit approval. Switching branches requires `ALLOW_SWITCH=1`.
A missing block is a failure, not a skip.

Issue text can specify arbitrary executables and arguments. Inspect the complete
suite list and the issue's edit history before typing `RUN`; this is a trust
decision, not a sandbox. For noninteractive use, `--trust-issue-suites` records
the same explicit trust decision. Shell syntax and quoting are unsupported; put
complex commands in a reviewed script instead. Do not grant trust to unreviewed
issue text or to an unreviewed changed branch.
