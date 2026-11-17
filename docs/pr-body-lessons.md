## 🔗 Issue

**Does not close any issue.** This came from a conversation after the #23 review rounds, not from a tracked issue — it is a process change, not a fix, so there is nothing here to close. Say so if you would rather it had an issue of its own before review.

## What this adds

`docs/LESSONS.md` records the mistakes that cost a review round: the scenario in facts, the mechanism that allowed it, the rule that follows, the enforcement tier, and whether it has recurred.

The design is taken from practices that measurably work rather than invented:

| Practice             | Source                       | What was taken                                                          |
| -------------------- | ---------------------------- | ----------------------------------------------------------------------- |
| Blameless postmortem | Google SRE Book / Workbook   | write promptly, review every entry, action items with owners            |
| Correction of Errors | Amazon COE                   | five whys must reach process, not "human error"; a **recurrence** field |
| ADR lifecycle        | Nygard                       | in the repo, reviewed with the change, superseded never rewritten       |
| Agent-context files  | CLAUDE.md/AGENTS.md practice | "corrected something twice? log it"; exact verify commands              |

Three entries, all recurrences from the last week:

- `L-0001` — a hash only exists on the branch that carries it (3×)
- `L-0002` — a handover must carry its own state (3×)
- `L-0003` — a test that cannot fail is not evidence (2×)

## 📐 Independent Plan vs Issue Plan — Alignment Check

There is no issue to align with, so the alignment here is against the decision that produced the file: **a lesson that is only written down decays**, which is what happened to `L-0001` inside one PR.

| Decision                         | How this PR meets it                                                                            |
| -------------------------------- | ----------------------------------------------------------------------------------------------- |
| One file, split only if it grows | `docs/LESSONS.md`, entries with stable ids                                                      |
| Tiered enforcement               | `guard:` or `attention:`; attention-only entries are listed at the top and counted by preflight |
| Seed only what recurred          | three entries, each with a recurrence count                                                     |
| Link rules and lessons both ways | rules 10–12 cite their lessons; a Lessons table maps them back                                  |
| A lesson should fail something   | `L-0001` is mechanised in `pr-body-check.sh`; the other two are honestly marked unmechanised    |

## ✅ Definition of Done — Checklist

- [x] The file states its own rules and `scripts/lessons-check.sh` enforces them.
- [x] Every `guard:` path is verified to exist by the checker.
- [x] The Unmechanized list is verified to match the attention-only entries.
- [x] `AGENTS.md` links both ways.
- [x] The new checker runs in `preflight.sh` and reports the attention count.
- [x] No product code, no dependency, no lockfile, no workflow change.

## 🔍 Evidence Provenance

| #   | Claim                                        | Label    | Evidence                                                                                                                             |
| --- | -------------------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | the file enforces its own format             | EXECUTED | `lessons-check: clean`, `3 entries · 1 guarded · 2 attention-only`                                                                   |
| 2   | a missing field is rejected                  | EXECUTED | mutation 2 → `FAIL L-0001: missing **Mechanism.**`, exit 1                                                                           |
| 3   | a guard path that does not exist is rejected | EXECUTED | mutation 1 → `FAIL L-0001: guard path does not exist`, exit 1                                                                        |
| 4   | the Unmechanized list is compared to reality | EXECUTED | mutation 3 → `FAIL Unmechanized: missing attention-only entries L-0003`                                                              |
| 5   | an invented commit hash is rejected          | EXECUTED | a body with a hash that is on no named ref → `FAIL 1 cited SHA(s) are not on <ref>`, exit 1                                          |
| 6   | a fenced quotation of a foreign hash passes  | EXECUTED | `--single-branch` clone of `docs/lessons`, body's only foreign hash inside a fence → `✔ PASS ... every cited SHA is on docs/lessons` |
| 7   | preflight runs the checker                   | EXECUTED | `PASS lessons-check 3 entries · 1 guarded · 2 attention-only`                                                                        |

## 🧪 Test Evidence

Checker on the real file:

```
lessons-check: docs/LESSONS.md
  3 entries · 1 guarded · 2 attention-only
lessons-check: clean
```

Preflight on a clean tree:

```
  PASS    pr-body-check              0 warnings, every SHA on the ref (live PR body for docs/lessons)
  PASS    lessons-check              3 entries · 1 guarded · 2 attention-only
  9 passed, 1 failed, 0 known (#20), 1 skipped
```

The one FAIL is `verify-issue 18`, which pins `branch = main` in its verify block and therefore fails on any PR branch; it reproduces identically on a detached `main`.

## Negative control

`revert -> delete the guard-path check from lessons-check.sh, and the renamed-path mutation passes silently with exit 0` — so that check, not the file itself, is what makes the mutation fail.

Four mutations, each applied to the committed file or body, each observed failing:

| Mutation                                            | Result                                                                       |
| --------------------------------------------------- | ---------------------------------------------------------------------------- |
| `guard:` path renamed to a file that does not exist | `FAIL L-0001: guard path does not exist: scripts/does-not-exist.sh` — exit 1 |
| an entry's `**Mechanism.**` marker removed          | `FAIL L-0001: missing **Mechanism.**` — exit 1                               |
| `L-0003` dropped from the Unmechanized list         | `FAIL Unmechanized: missing attention-only entries L-0003` — exit 1          |
| a PR body citing a hash on no named ref             | `FAIL 1 cited SHA(s) are not on <ref>` — exit 1                              |

## 🖥 Manual Verification

```
$ BODY_REF=origin/docs/lessons BODY_FILE=docs/pr-body-lessons.md ./scripts/pr-body-check.sh
  source: BODY_FILE=docs/pr-body-lessons.md (11475 chars, ref origin/docs/lessons)
  ✔ PASS guard emits 0 warnings; every cited SHA is on origin/docs/lessons
```

The check earns its place on real data: PR #32's body cited a commit hash that lived only on the author's branch, and every check we had passed it for two review rounds. That hash appears below inside a fence, because a fence is a quotation and a bare citation from another branch is what this check now refuses:

```
8ad4717 does not resolve to a commit here     (the old guard, for a hash on another branch)
```

## 🔁 Review Rounds

**Round 1** (external review, six findings, one medium):

1. **Medium — the hash guard asked the wrong question.** It tested whether a commit exists in the _reader's_ object store, not whether it is on the branch under review. In a `--single-branch` clone of `docs/lessons`, this PR's own body failed with `does not resolve to a commit here` for a hash that lived on another branch, and `LESSONS.md` says the rule is "must resolve on the branch that document ships on". It now fails on **non-ancestry** against the reviewed ref, defaulting to the checked-out branch, and honours the "name the branch" exception on lines that say where a commit lives. Reproduced both ways: the merged guard exits 1 in that clone, this one exits 0 with a note.
2. **The hash extraction scanned fenced blocks**, which the guard above it treats as quotations. Fences are now stripped before extraction.
3. **`preflight.sh` checked `docs/pr-body-21.md`**, never the PR's own body, and would have reported a hash-only failure as "0 warning(s)". It now checks the live PR body when `gh` resolves one for the branch, falls back to `BODY_FILE`, and otherwise **says it cannot check** instead of passing. The failure row names both counts: `0 warning(s), 1 hash failure(s)`.
4. **`BODY_REF` was dead code.** It is now the documented way to check another PR's body, since the ref defaults to the checked-out branch.
5. **`lessons-check.sh` was blind to an entry whose heading it cannot parse** — changing the em dash made an entry vanish from every check. It now refuses any `### ` heading that does not parse.
6. **Anti-scope counted three commits; there are four.**

**Round 2** (external review, one medium, four low):

1. **Medium — the exception was lexical, not verified.** `docs/` matched any repo path, so a fabricated hash passed on a line mentioning `docs/foo.md`; and naming `origin/main` exempted a hash it does not carry, exactly as naming the branch that did. The exemption now resolves the ref and requires `merge-base --is-ancestor`; a ref named but absent from the clone fails with "fetch it, or quote the hash in a fence", and a ref present but not carrying the hash fails naming both.
2. **`## Unmechanized (n)` was unverified.** The tally is now checked against the list below it.
3. **"Four commits" was five.**
4. **Quoted output was stale and one command could not run on this branch.** The manual-verification command checks this branch's own body with an explicit ref, and the quoted `source:` line includes the ref it checked.
5. **"This body cites no SHAs" was false** — it appears in one fenced quotation, and the Limits bullet now says that instead.

**Round 3** (the PR's own gate caught it on the author's machine):

1. **The hash guard would not start on macOS bash 3.2.** It opened a heredoc inside `$( ... )`, which bash 5 parses and bash 3.2 does not — the reviewer's run failed at line 130 with an unmatched-backtick error. The heredoc now writes to a file at command level and the variable is read back. Every local run of that check in the previous two rounds was on bash 5.2, which is why nobody saw it.
2. **The bash-3.2 scan had a blind spot** for exactly that class. It now also flags a heredoc opened inside a command substitution, and the pattern immediately found `repair-db.sh`, pre-existing on `main`, with the same defect; it is fixed here. It also found `scripts/apply-issue-25-retype.sh`, which exists only on the session branch and is fixed there — that script is not in this PR because the #25 work it belongs to has not merged.
3. **This is the failure mode the lesson file is about.** A check verified only on the author's shell is `L-0003` in another costume: the mutation "run it on bash 3.2" was never performed.

## 🚫 Anti-Scope Compliance

Seven files, eight commits: `docs/LESSONS.md` (new), `scripts/lessons-check.sh` (new), `scripts/pr-body-check.sh` (a hash check appended), `scripts/preflight.sh` (a lessons row and one new bash-3.2 pattern), `scripts/repair-db.sh` (one heredoc moved out of a command substitution, found by that pattern), `AGENTS.md` (links), `docs/pr-body-lessons.md` (this body). No product code, no migration, no new dependency, no lockfile change, no change to `.github/workflows`.

## Limits

- **Two of the three lessons are unmechanised.** `L-0002` (handover state) and `L-0003` (mutation discipline) have no gate that can see them today, so they are listed as attention-only rather than described as solved — and each now names its **promotion path** rather than being called unfixable. For `L-0003` that is a mutation runner over changed files; the work is manual only because Stryker and `cargo-mutants` are not installed.
- **The hash check is a new failure mode for existing bodies.** Any PR body citing a commit from another branch now fails until the citation is removed or the branch is named. That is intended, but it is a behaviour change to an existing gate and worth a deliberate look.
- **This body cites no commit hashes outside fenced quotations.** The hashes change when this is cherry-picked onto a new branch, and a bare hash that is not on its own branch is precisely what `L-0001` records. The one historical hash appears only inside a fence, where the guard treats it as a quotation rather than a claim.
