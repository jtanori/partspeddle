# LESSONS.md — what went wrong, why, and what now prevents it

This is the record of mistakes that cost us a review round or a retried command. It exists
because prose decays and guards do not: a lesson that is only remembered gets corrected again
in the next session, which is exactly what happened to `L-0001` three times inside one PR,
and to `L-0004` in the round that merged its guard.

Three artefacts own three different things:

| Artefact          | Answers                                               |
| ----------------- | ----------------------------------------------------- |
| `docs/adr/`       | "why is the system built this way?"                   |
| `AGENTS.md`       | "what must I do now?"                                 |
| `docs/LESSONS.md` | "what went wrong, and what stops it happening again?" |

Each `AGENTS.md` rule that came from a mistake cites its lesson ID; each lesson cites the
guard that enforces it. A rule with no lesson is dogma. A lesson with no guard is decoration.

## How to add an entry

- Write it in the PR that fixes the mistake, while the details are still checkable.
- Keep it under ~20 lines. If it needs more, the mechanism is not yet understood.
- Fill every field. **Mechanism** is not "someone slipped" — it is the property of the process
  or the tool that allowed the slip. Amazon's COE process rejects a root cause of "human error"
  for this reason.
- **Recurrence** is the important one. If this has happened before, say why the earlier fix did
  not hold. That is the field that stops this file becoming a diary.
- Enforcement is one of two tiers:
  - `guard:` a test, script or check that fails. Quote its path; `scripts/lessons-check.sh`
    verifies every quoted path exists.
  - `attention:` nothing mechanical yet. These are listed under **Unmechanized** below and
    counted by `preflight.sh`, so the debt stays visible instead of being forgotten.

Entries are never deleted. If one stops being true, mark it superseded and link forward.

## Unmechanized (2)

- `L-0002` — handovers must carry their own state. No test can catch a wrong branch name; the
  check is whether the block was run against the stated ref before it was sent. Promotes to a
  smoke-run script once handovers are committed rather than pasted.
- `L-0003` — a test that cannot fail is not evidence. Mutation is a manual step until a runner
  does it: Stryker or `cargo-mutants` over changed files.

### L-0004 — A check verified on a different shell is not verified

- **When.** 2026-11-17 · PR #33, round 3 · **recurrence: 1×** (one defect, three scripts)
- **Scenario.** The hash guard was written, run and mutation-tested over two review rounds, all
  on bash 5.2. On the reviewer's machine — macOS `/bin/bash` 3.2 — it died at parse time with
  `unexpected EOF while looking for matching \`` and never reached a single check. The same
  construct was already in two other scripts, one of which had never been run at all.
- **Mechanism.** "Verified" meant "verified here". The check was exercised in the author's
  environment and nowhere else, so every passing run confirmed the logic and none confirmed
  that the file would execute where it ships.
- **Rule.** Say which environment a check was run in, and run it in the one the users have.
  For shell scripts in this repo that is bash 3.2: `env -i PATH=/bin:/usr/bin /bin/bash -n`.
- **Enforcement.** `guard:` `scripts/preflight.sh` scans every tracked shell script for this class —
  a heredoc opened inside a command substitution, which bash 5 accepts and 3.2 rejects — and
  fails naming the file and line. It is the last alternative in the bash-3.2 row. The scan is
  a class detector, not a shell emulator: 3.2 differences outside that pattern are still only
  caught by running the script on 3.2.
- **Recurrence.** First occurrence, found the day the check merged — by the reviewer, not by
  us. The three scripts sharing the defect is the reason it is a scan and not a note.

### L-0005 — A commit inherits its parent from ambient state

- **When.** 2026-11-17 · the session behind PR #33 and the profile work · **recurrence: 4×**
- **Scenario.** The working tree kept its files while `HEAD` was reset to the branch's
  original base. Four commits were built on that base, each recording a tree that deleted
  dozens of files the remote branch still had. Every push was refused as non-fast-forward,
  so none landed — but only because the remote happened to be ahead.
- **Mechanism.** A commit's parent is whatever `HEAD` points at, and nothing in the commit
  command says what that should be. The tree looked current, so the commit looked current:
  `git status` compares the index with `HEAD`, never with the remote, so a hundred deletions
  appeared as a tidy list of additions.
- **Rule.** Say what the parent is before committing — `git log --oneline -1` — and confirm
  the remote tip is an ancestor before pushing. When the tree and `HEAD` disagree about
  which commit this is, reset to the remote and re-apply the files; do not commit what is
  on disk.
- **Enforcement.** `guard:` `.githooks/pre-commit` refuses a commit whose staged tree deletes
  files the upstream still has, after subtracting the deletions the commit actually intends
  (those visible against `HEAD`), so a deliberate `git rm` still passes. `ALLOW_DELETE=1`
  for the rest. `scripts/pre-commit-selftest.sh` proves both halves and runs in
  `scripts/preflight.sh`.
- **Recurrence.** Four times in one session, every one caught by a push rejection rather
  than by a check of ours. It is a guard now because "remember to look" is exactly the kind
  of rule that works only when a machine enforces it.

### L-0006 — A piped command reports the last pipe's status

- **When.** 2026-11-17 · PR #34 and PR #35, one command each · **recurrence: 2× in one minute**
- **Scenario.** Both PR bodies were posted with `gh pr edit 34 --body-file ... | tail -3`. Each
  printed a Projects deprecation notice and nothing else, and each was reported as done. Neither
  body changed: `gh pr edit` had exited **1**. What noticed was the guard's own output line,
  `source: PR #34 (9201 chars)` against a file of 10,765 — the published text was an old length.
- **Mechanism.** The pipe. `cmd | tail -3` returns `tail`'s status, so a failed mutation looked like
  a successful command, and the only text it produced was a warning about something else entirely.
  Every script in this repository opens with `set -uo pipefail` for exactly this reason; an ad-hoc
  command in a session inherits no such convention, which is how the rule's own author broke it.
- **Rule.** Verify a remote mutation by reading back what was written, never by the command's
  output. And when a one-liner is piped, the status you are shown belongs to the last stage.
- **Enforcement.** `guard:` `scripts/pr-body-check.sh`: run as `PR_NUMBER=n` it reads the
  **published** body, prints its real length, and fails on the warnings that body would emit — so a
  silent no-op shows up as a stale character count plus a red. It is how this was caught, and it is
  the only check in the repository that reads what the PR carries rather than the file on disk.
- **Recurrence.** First occurrence, twice within one minute, on two PRs. It earns a guard rather
  than a resolution because the read-back tool already existed and simply was not run after the
  write.

## Index

| ID     | Lesson                                                | Since      | Enforcement |
| ------ | ----------------------------------------------------- | ---------- | ----------- |
| L-0001 | A hash only exists on the branch that carries it      | 2026-11-17 | guard       |
| L-0002 | A handover must carry its own state                   | 2026-11-17 | attention   |
| L-0003 | A test that cannot fail is not evidence               | 2026-11-17 | attention   |
| L-0004 | A check verified on a different shell is not verified | 2026-11-17 | guard       |
| L-0005 | A commit inherits its parent from ambient state       | 2026-11-17 | guard       |
| L-0006 | A piped command reports the last pipe's status        | 2026-11-17 | guard       |

## Entries

### L-0001 — A hash only exists on the branch that carries it

- **When.** 2026-11-17 · PR #32, review rounds 2–3 · **recurrence: 3×**
- **Scenario.** The PR body named `8ad4717` as its failing control. The reviewer ran
  `git cat-file -t 8ad4717` and got _not a valid object_: that commit existed only on the
  author's branch, and the PR's control was `f9d22a4` after the cherry-pick. Two rounds later
  the same class of error appeared again — a reply claimed the body had been corrected because
  the _file_ had been corrected, while the PR's body field still carried the old hash.
- **Mechanism.** Every citation was written while looking at one tree and read on another.
  Nothing connected the text to the ref the reader would open, so a "correct" edit to a file
  could leave the published text wrong and still pass every check we had.
- **Rule.** A SHA in a document must resolve on the branch that document ships on. If a hash
  exists only elsewhere, say which branch it is on in the same sentence.
- **Enforcement.** `guard:` `scripts/pr-body-check.sh` extracts hex tokens outside fenced
  blocks and fails when one is not an **ancestor of the reviewed ref** — the question the rule
  asks. Asking only whether the object is present was a weaker check that passed here and
  failed in a single-branch clone of the same branch. The exception is a **named ref that
  resolves and carries the commit**: naming a ref is not enough, and a line naming `docs/foo.md`
  exempts nothing because that does not resolve to a commit. A ref named but absent from the
  clone fails with "fetch it, or quote the hash in a fence" — a fenced hash is a quotation, not
  a claim. The ref under review defaults to the checked-out branch and is set with `BODY_REF`
  for another PR's body.
- **Recurrence.** Third occurrence, and the first two fixes were attention-only — a sentence
  added to a shared rule nobody could check. This one became a guard, which is the only reason
  it should stay fixed.

### L-0002 — A handover must carry its own state

- **When.** 2026-11-17 · PR #32 handovers, and 2026-11-18 · the mutants handover · **recurrence: 4×**
- **Scenario.** Three handover blocks failed on the recipient's machine: one switched to a
  misspelled branch, one cited a SHA the recipient's clone had never fetched
  (`fatal: bad revision 'caca5ad'`), and one would have failed on a `package.json` conflict
  because the target branch was behind `main`. Each time the recipient had to diagnose state
  the block should have established itself. A fourth block, a day later, opened with
  `git cherry-pick 2b9ec1b 88af3c5` and no `git fetch` above it; the recipient's clone answered
  `fatal: bad revision '2b9ec1b'` — the same error, word for word, as the second.
- **Mechanism.** The block was written from the author's working state, which already contained
  the fetch, the branch and the objects. Nothing in the block re-created that state, so it only
  worked where it was written.
- **Rule.** A handover fetches the ref it needs, names the branch it switches to, and cites
  full SHAs — in one command. Run it against a clean checkout of the target ref before sending
  it, not after the recipient reports the failure.
- **Enforcement.** `attention:` no test can see a wrong branch name. The check is procedural:
  the block is executed against a throwaway worktree at the target tip before it is sent.
  **Promotion path:** commit handovers as `scripts/land-*.sh` (as `land-pr21.sh` already is)
  instead of pasting them into chat, then have preflight smoke-run each one in a worktree at
  the ref it names. A wrong branch name or an unfetched SHA then fails a script, not a person.
- **Recurrence.** Fourth occurrence. Three were called out and then repeated, which is the
  definition of a lesson that needs a guard — but the only guard available is the discipline of
  running the block, so it stays on the attention list. The fourth says something the first
  three did not: the entry already named the fix, in the imperative, addressed to the reader,
  and the author of the fourth block had read it. A sentence telling someone what to remember
  does not reach the moment the block is written, which happens in the author's clone where
  the objects are already present. That is the argument for the promotion path below rather
  than for a fifth sentence.

### L-0003 — A test that cannot fail is not evidence

- **When.** 2026-11-17 · PR #32, rounds 2–3, and issue #19 · **recurrence: 2×**
- **Scenario.** Two reviewer findings were "this test cannot fail": the seller half of a
  response had no test at all, and a later race test stubbed the very method under test
  (`updateBuyerProfile: async () => null`), so it proved a 404 response while never performing
  a write. The implementation was wrong in both cases and the suite was green.
- **Mechanism.** The tests were written to describe the intended behaviour rather than to
  distinguish it from the broken behaviour. A green run was treated as evidence without asking
  what change would turn it red.
- **Rule.** State the mutation before claiming coverage: name the edit that should make this
  test fail, apply it, and check that exactly the intended test fails. A test with no such
  mutation has unknown value.
- **Enforcement.** `attention:` mutation is manual. Where it has been done, the PR body records
  the mutation and its failure message, so a reviewer can repeat it.
  **Promotion path:** a mutation runner over changed files in CI — Stryker for TypeScript,
  `cargo-mutants` for Rust. Neither is installed yet, which is the only reason this is manual;
  it is not a task that inherently needs a human.
- **Recurrence.** The same finding arrived in two consecutive rounds, which is why it is written
  down rather than fixed twice.
