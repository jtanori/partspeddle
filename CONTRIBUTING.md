# Contributing to PartsPeddle

PartsPeddle uses advisory process governance: the workflow guard warns but does not block merges.
Agents and contributors are still expected to follow the documented lifecycle.

## Before You Start

1. Read `AGENTS.md`.
2. Read `docs/workflow/ISSUE_LIFECYCLE.md`.
3. Pick an issue labeled `status:ready`.
4. Verify dependencies are merged/verified.
5. Assign yourself and set `status:in-progress`.

## Issue Quality Bar

A good issue includes:

- Goals.
- Feature List.
- Constraints.
- Dependencies and prerequisites.
- Evidence/research.
- Planned Changes.
- Definition of Done.
- Testing Requirements.
- What NOT to Do.
- Rollback Plan.

Incomplete issues should receive `blocked:spec` or `needs:context`.

## While You Work

- Follow the 11-step lifecycle.
- Investigate the codebase independently.
- Compare your plan to the issue plan.
- Document drift.
- Amend issues when needed.
- Produce evidence.
- Do not close multiple issues without per-issue evidence.

## Commits

Use:

`type(scope): description (#issue)`

Examples:

- `feat(fitment): add NHTSA vehicle importer (#3)`
- `fix(payments): require border scanner secret (#8)`
- `chore(db): add fitment tables migration (#1)`

Use standard commits. Do not amend or force-push `main` when open PRs/branches exist.

Mechanical reformatting commits are listed in `.git-blame-ignore-revs`. Configure it once —
`git config blame.ignoreRevsFile .git-blame-ignore-revs` — so `git blame` steps over them
instead of attributing every line in a file to a whitespace change.

## When You're Done

- Use `.github/pull_request_template.md`.
- Attach test output and manual verification.
- Request review.
- Do not self-merge unless explicitly authorized.
