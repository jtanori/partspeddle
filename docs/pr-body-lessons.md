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

| #   | Claim                                        | Label    | Evidence                                                                   |
| --- | -------------------------------------------- | -------- | -------------------------------------------------------------------------- |
| 1   | the file enforces its own format             | EXECUTED | `lessons-check: clean`, `3 entries · 1 guarded · 2 attention-only`         |
| 2   | a missing field is rejected                  | EXECUTED | mutation 2 → `FAIL L-0001: missing **Mechanism.**`, exit 1                 |
| 3   | a guard path that does not exist is rejected | EXECUTED | mutation 1 → `FAIL L-0001: guard path does not exist`, exit 1              |
| 4   | the Unmechanized list is compared to reality | EXECUTED | mutation 3 → `FAIL Unmechanized: missing attention-only entries L-0003`    |
| 5   | an invented commit hash is rejected          | EXECUTED | unresolvable hash in a body → `FAIL 1 cited SHA(s) do not resolve`, exit 1 |
| 6   | real bodies still pass                       | EXECUTED | PR #32 body → `✔ PASS ... every cited SHA resolves`                        |
| 7   | preflight runs the checker                   | EXECUTED | `PASS lessons-check 3 entries · 1 guarded · 2 attention-only`              |

## 🧪 Test Evidence

Checker on the real file:

```
lessons-check: docs/LESSONS.md
  3 entries · 1 guarded · 2 attention-only
lessons-check: clean
```

Preflight on a clean tree:

```
  PASS    pr-body-check              0 warnings (docs/pr-body-21.md)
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
| a PR body citing an unresolvable commit hash        | `FAIL 1 cited SHA(s) do not resolve in this repository` — exit 1             |

## 🖥 Manual Verification

```
$ BODY_FILE=docs/pr-body-23.md ./scripts/pr-body-check.sh
  source: BODY_FILE=docs/pr-body-23.md (15847 chars)
  ✔ PASS guard emits 0 warnings; every cited SHA resolves
```

The new hash check earns its place on real data: PR #32's body cited `8ad4717`, a commit that existed only on the author's branch, and every check we had passed it for two review rounds.

## 🚫 Anti-Scope Compliance

Six files, three commits: `docs/LESSONS.md` (new), `scripts/lessons-check.sh` (new), `scripts/pr-body-check.sh` (a hash check appended), `scripts/preflight.sh` (one row), `AGENTS.md` (links), `docs/pr-body-lessons.md` (this body). No product code, no migration, no new dependency, no lockfile change, no change to `.github/workflows`.

## Limits

- **Two of the three lessons are unmechanised.** `L-0002` (handover state) and `L-0003` (mutation discipline) have no gate that can see them today, so they are listed as attention-only rather than described as solved — and each now names its **promotion path** rather than being called unfixable. For `L-0003` that is a mutation runner over changed files; the work is manual only because Stryker and `cargo-mutants` are not installed.
- **The hash check is a new failure mode for existing bodies.** Any PR body citing a commit from another branch now fails until the citation is removed or the branch is named. That is intended, but it is a behaviour change to an existing gate and worth a deliberate look.
- **This body deliberately cites no SHAs.** The commit hashes change when this is cherry-picked onto a new branch, and a body citing a hash that does not exist on its own branch is precisely what `L-0001` records.
