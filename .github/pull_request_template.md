## 🔗 Issue

<!--
Choose ONE. Leaving this ambiguous is how a merged PR left Issue #2 open with
nobody noticing, and how a Workflow Guard warning fired on a PR that was
deliberately not closing anything.

  Closes #<n>      — only when the issue's DoD is evidenced IN THIS PR
  Refs #<n>        — related, does not close
-->

Closes #<number>

**Closing decision:** <!-- state it plainly: which issue, if any, and why -->

## 📐 Independent Plan vs Issue Plan — Alignment Check

> Per `docs/workflow/ISSUE_LIFECYCLE.md`.

- [ ] I read the issue spec in full before writing code.
- [ ] I checked prerequisites by **ancestry or commit**, not by issue state.
- [ ] I inspected the current codebase independently.
- [ ] I compared my independent plan against the issue's Planned Changes.
- [ ] My implementation plan matched the issue's plan, OR I documented drift below.

**Independent plan summary:**

**Alignment result:**

**Drift notes, if any:**

## 🧾 Evidence Provenance

Every block of evidence below carries one label. Unlabelled evidence is treated
as not provided.

| Label      | Means                                                        |
| ---------- | ------------------------------------------------------------ |
| `EXECUTED` | I ran this and pasted the real output, this PR, this commit. |
| `DERIVED`  | I concluded this by reading code. Not run. Could be wrong.   |
| `NOT RUN`  | Known to be required, deliberately not done. Say why.        |

| #   | Claim | Label                        | Evidence |
| --- | ----- | ---------------------------- | -------- |
| 1   |       | EXECUTED / DERIVED / NOT RUN |          |

## ✅ Definition of Done — Checklist

Copy the issue's DoD checklist here and tick each item with evidence.

- [ ] (paste from issue)

## 🧪 Test Evidence

Paste actual command output. Do not write only "tests pass".

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm exec turbo run test:bdd --force
./scripts/guard-selftest.sh
./scripts/verify-issue.sh <issue>
```

**Negative controls.** For each behavioural fix, show the suite failing when the
fix is reverted. A test that has never been observed to fail is not evidence.

```
revert -> (paste failing output)
restore -> (paste passing output)
```

## 🖥 Manual Verification

Include screenshots, curl transcripts, psql output, browser checks, or service
logs proving the feature works end-to-end.

**Reachability:** for each endpoint or screen claimed above, state how it was
reached (URL, click path, command). "Tested the handler directly" does not prove
the route is mounted. See Issue #19 for a case where it was not.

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

## 🔁 Review Rounds

- [ ] This is round 1, 2, or 3 (per `docs/workflow/PR_REVIEW.md`).
- [ ] If round 3 requested changes: **stop** and open the retrospective instead of
      a fourth round.

## ℹ️ Advisory Mode Note

Workflow Guard is advisory: it emits warnings but does not block merge.
The author and reviewer are still expected to follow the documented workflow.
