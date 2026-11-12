## 🔗 Issue

Closes #<number>

If this PR closes multiple issues, list each one separately and provide per-issue evidence below.

## 📐 Independent Plan vs Issue Plan — Alignment Check

> Per `docs/workflow/ISSUE_LIFECYCLE.md`.

- [ ] I read the issue spec in full before writing code.
- [ ] I checked prerequisites and dependencies before starting.
- [ ] I inspected the current codebase independently.
- [ ] I compared my independent plan against the issue's Planned Changes.
- [ ] My implementation plan matched the issue's plan, OR I documented drift below.

**Independent plan summary:**

**Alignment result:**

**Drift notes, if any:**

## ✅ Definition of Done — Checklist

Copy the issue's DoD checklist here and tick each item with evidence.

- [ ] (paste from issue)

## 🧪 Test Evidence

Paste actual command output. Do not write only "tests pass".

```bash
make setup
make test
cargo check --workspace
pnpm typecheck
pnpm lint
```

## 🖥 Manual Verification

Include screenshots, curl transcripts, psql output, browser checks, or service logs proving the feature works end-to-end.

## 🚫 Anti-Scope Compliance

- [ ] I did not modify anything in the issue's "What NOT to Do" list.
- [ ] I did not close unrelated issues or silently fix unrelated bugs.
- [ ] I did not use a bulk `Closes #...` list without per-issue evidence.

## 🔒 Security & Observability Checklist

- [ ] No secrets committed.
- [ ] New endpoints have authn + authz.
- [ ] User input is validated.
- [ ] Parameterized SQL only.
- [ ] Structured logs/errors added for new critical paths.

## ⏪ Rollback Verified

- [ ] Rollback plan from issue is still accurate.
- [ ] Rollback was tested locally, or N/A is explained.

## ℹ️ Advisory Mode Note

Workflow Guard is advisory: it emits warnings but does not block merge.
The author and reviewer are still expected to follow the documented workflow.
