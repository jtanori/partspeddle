# A command that fails quietly is not a command that succeeded

This PR does not close an issue. It adds one lesson, `L-0006`, for the failure that
produced it: two pull-request bodies reported as updated, and neither was.

## What happened

Both PR bodies were posted with the same shape of command:

```
gh pr edit 34 --body-file docs/pr-body-db-profile.md | tail -3
```

Each printed a "Projects (classic) is being deprecated" notice and nothing else. Neither
body changed — `gh pr edit` had exited **1**, and the pipe reported `tail`'s **0**. The
bodies kept their old text while the files beside them carried the new.

What noticed was the guard's own output line, run afterwards against the published body:

```
  source: PR #34 (9201 chars, ref origin/test/db-profile)
  ✘ FAIL guard emits 1 warning(s):
      ::warning::PR body declares neither a closing keyword nor a 'does not close' decision.
```

9,201 characters against a file of 10,765. The published text was an old length, and the
warning was the one the corrected file was written to remove.

## The rule

Verify a remote mutation by reading back what was written, never by the command's output.
A piped one-liner answers with the status of its last stage, and every script in this
repository opens with `set -uo pipefail` for exactly that reason — an ad-hoc command in a
session inherits no such convention, which is how the rule's own author broke it.

## 🧪 Test Evidence

The enforcement is the read-back that already existed and was not run. It reads the
**published** body, so it fails on a stale one and passes on a current one:

```
$ PR_NUMBER=34 BODY_REF=origin/test/db-profile ./scripts/pr-body-check.sh
  source: PR #34 (9201 chars, ref origin/test/db-profile)
  ✘ FAIL guard emits 1 warning(s):
      ::warning::PR body declares neither a closing keyword nor a 'does not close' decision.
EXIT34=1

$ gh api -X PATCH repos/jtanori/partspeddle/pulls/34 -F body=@docs/pr-body-db-profile.md --jq '.html_url'
https://github.com/jtanori/partspeddle/pull/34

$ PR_NUMBER=34 BODY_REF=origin/test/db-profile ./scripts/pr-body-check.sh
  source: PR #34 (10765 chars, ref origin/test/db-profile)
  ✔ PASS guard emits 0 warnings; every cited SHA is on origin/test/db-profile
EXIT34=0
```

`io 1` then `0`, with the character count as the discriminator: the number is the
published body, not the file, so a silent no-op cannot hide behind it.

`./scripts/lessons-check.sh` → `6 entries · 4 guarded · 2 attention-only`, clean.

## Negative control

The tool failing on the stale body, and the same tool passing once the body was really
written:

```
revert -> the PATCH (skip it; check the body that is still there)
  source: PR #35 (6407 chars, ref origin/chore/pre-commit-guard)
  ✘ FAIL guard emits 1 warning(s)
apply  -> the PATCH, re-read
  source: PR #35 (7981 chars, ref origin/chore/pre-commit-guard)
  ✔ PASS guard emits 0 warnings
```

## 🖥 Manual Verification

- `PR_NUMBER=34 … pr-body-check.sh` before the PATCH: exit 1, 9,201 chars.
- The PATCH itself, then the read-back: `gh pr view 34 --json body -q .body` diffed against
  the file shows one extra trailing newline and nothing else, so the published body is the
  file verbatim and the 10,765 is a real count of it rather than of a stale copy.
- `PR_NUMBER=34 …` and `PR_NUMBER=35 …` after: both exit 0.
- `./scripts/lessons-check.sh` before and after the entry: clean both times.
- `npx prettier --check docs/LESSONS.md`.

## 🔍 Evidence Provenance

| #   | Claim                                               | Provenance | Evidence                                                                      |
| --- | --------------------------------------------------- | ---------- | ----------------------------------------------------------------------------- |
| 1   | the piped command exited 1 and reported success     | EXECUTED   | `EDIT_EXIT=1` on a clean re-run with no pipe; the body unchanged              |
| 2   | the published bodies were stale                     | EXECUTED   | 9,201 and 6,407 chars against files of 10,765 and 7,981                       |
| 3   | the guard notices a stale published body            | EXECUTED   | `PR_NUMBER=34` exit 1 before the PATCH, exit 0 after                          |
| 4   | the lesson file still enforces its own format       | EXECUTED   | `lessons-check: clean`, `6 entries · 4 guarded · 2 attention-only`            |
| 5   | the guard path named in the entry exists            | EXECUTED   | `lessons-check.sh` fails when a `guard:` path does not, and it passed         |
| 6   | this would have been caught earlier had it been run | DERIVED    | the check existed and was green on the file; nothing invoked it after a write |

## 📐 Independent Plan vs Issue Plan — Alignment Check

No issue, and no plan was written for this: the failure was observed, recorded the same
day, and the fix is one entry plus the check that already existed. The decision taken:

| Decision                                               | Taken | Shipped                                               |
| ------------------------------------------------------ | ----- | ----------------------------------------------------- |
| A lesson, not a new script                             | yes   | yes — one entry, no new file                          |
| Enforcement is the existing read-back, not a new guard | yes   | yes — `scripts/pr-body-check.sh`, already shipped     |
| No new `AGENTS.md` rule                                | yes   | yes — same as `L-0004`, which has a guard and no rule |

## ✅ Definition of Done — Checklist

- [x] `L-0006` written with all six fields
- [x] Index row added; `lessons-check.sh` clean
- [x] Enforcement names a guard that exists and was run
- [x] The stale-then-current read-back pasted, not described
- [x] No `AGENTS.md` rule invented for a tooling trap that one read-back closes
- [ ] A guard that runs the read-back automatically — none exists; the run is manual

## 🚫 Anti-Scope Compliance

No product code, no dependency, no workflow change, no new script. One entry in
`docs/LESSONS.md`, one index row. `preflight.sh` counts the file's tallies and picks up the
change without modification.

## Limits

- **The guard still has to be run.** Nothing invokes `pr-body-check.sh` after a body is
  PATCHed; it is a habit, and this lesson is the record of what the habit is worth. Making
  it automatic needs a bot or a workflow, and the workflow executes zero steps.
- **The mechanism is bash, not `gh`.** `gh pr edit` failing on the deprecated Projects
  field is the trigger; the lesson is the pipe that hid it, which will apply to any command.
