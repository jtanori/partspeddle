# Refuse a commit that silently reverts its branch

This PR does not close an issue. It is the guard for `L-0005`, written the same day the failure
it prevents happened four times.

## What happened

An agent session rebuilt its working tree after the environment reset `HEAD` to the branch's
original base, while leaving the newer files on disk. Four commits were built on that base.
Each recorded a tree that deleted dozens of files the remote branch still had — and `git status`
showed a tidy list of additions, because it compares the index with `HEAD`, never with the remote.

Every push was rejected as non-fast-forward. That is luck, not a control: a stale commit shaped
like a fast-forward would have landed.

## The rule

Compare the staged tree with the upstream branch, then **subtract the deletions this branch
intends**. Intended means two things, and the first review round proved they are not the same:

- what this commit removes — visible against `HEAD`, which is what `git rm` produces;
- what earlier commits on this branch already removed, measured from
  `merge-base(HEAD, upstream)`.

Subtracting only the first refuses every commit _after_ a deliberate deletion, forever, because the
dropped file stays missing from the upstream's point of view until a push catches the remote up.
That was the review's first Medium: the guard told the branch it was a stale base when it was the
branch's own decision, and the message described a deletion the commit did not contain.

| Situation                                  | Deletions vs upstream | Intended | Result                        |
| ------------------------------------------ | --------------------- | -------- | ----------------------------- |
| stale base + a new file                    | 1..n                  | 0        | **refused**                   |
| `git rm file` on a current base            | 1                     | 1        | allowed                       |
| a later commit, after an earlier `git rm`  | 1                     | 1        | allowed                       |
| upstream configured, its tracking ref gone | —                     | —        | falls back to `origin/<name>` |
| branch with no upstream at all             | —                     | —        | allowed, no comparison exists |

`ALLOW_DELETE=1` covers the deliberate case, and the failure message names it.

`@{upstream}` is only trusted once it **resolves**. It answers with the literal string
`@{upstream}` and exit 128 when the ref is gone — pruned, or a `--single-branch` clone — and taking
that as a name made the guard diff against nothing and pass. That was the review's second finding
that could silently disable the guard, and it now falls back instead.

The recovery in the message is non-destructive. `git reset --hard <upstream>` on its own deletes the
staged new files — the work being rescued — so the message says `git stash push -u`, reset, `stash
pop`, and `AGENTS.md` rule 13 says the same.

## 🧪 Test Evidence

```
$ ./scripts/pre-commit-selftest.sh
  ✓ refuses a tree that drops a file the upstream has
  ✓ ALLOW_DELETE=1 lets a deliberate deletion through
  ✓ allows a deliberate git rm
  ✓ a deletion made by an earlier commit does not refuse this one
  ✓ no upstream configured: compares against origin/<branch> and refuses
  ✓ upstream configured, its ref gone: falls back, refuses, and names the ref
  ✓ stays silent when the branch has no upstream

PASS 7  FAIL 0
```

The first version of this fixture passed case 1 while testing nothing: the temp repo had no
configured remote, so `origin/main` was not a remote-tracking branch, the hook found no upstream
and correctly stayed silent. The fixture was the defect. It now adds a remote before setting
tracking, and case 1 fails if the hook stops refusing.

## Negative control

Every run below is the same selftest with one thing broken. The third is the hook as it shipped in
the first version, before this review round — that is the evidence that the two new cases catch real
bugs rather than passing vacuously.

```
revert -> the subtraction (deletions vs upstream, unfiltered)
  ✘ expected exit 0 on a git rm, got 1
  ✘ expected exit 0 after an earlier deletion, got 1
PASS 5  FAIL 2

revert -> the whole guard (hook exits 0)
  ✘ expected exit 1 on a stale base, got 0
  ✘ no upstream configured: expected exit 1 via the fallback, got 0
  ✘ upstream configured but its ref gone: expected exit 1, got 0
PASS 4  FAIL 3

before -> the hook as shipped (one subtraction, @{upstream} trusted)
  ✘ expected exit 0 after an earlier deletion, got 1
  ✘ upstream configured but its ref gone: expected exit 1, got 0
PASS 5  FAIL 2
```

Removing the subtraction makes the hook refuse ordinary deletions — the noise that gets a guard
deleted. Removing the guard makes it accept a stale base. And the shipped version refused the
branch's own earlier deletion while silently passing when its upstream ref had been pruned.

Case 5 passes on both versions, which is the honest way to describe it: the `origin/<branch>`
fallback existed and worked, but nothing exercised it, so the case is coverage rather than a
regression test for a bug. Case 6 is the one that would have caught the silent bypass.

### Why cases 5 and 6 both stay

After the fix they take the same path, and a reviewer is right to look at them twice. Three more
mutations settle it — each is red on exactly one case:

```
stand down when the upstream is configured but unusable
  ✘ upstream configured but its ref gone: expected exit 1, got 0
PASS 6  FAIL 1

fall back only when a config exists (the mirror image)
  ✘ no upstream configured: expected exit 1 via the fallback, got 0
PASS 6  FAIL 1

refuse correctly, but print a ref it never compared against
  ✘ upstream configured but its ref gone: the refusal did not name origin/work
PASS 6  FAIL 1
```

The first is the tempting refactor — treat a broken upstream like no upstream and stay quiet — and
case 5 stays green through it. The second is the same mistake in reverse. The third exists because
case 6 also asserts _what the refusal says_, not only that it refused. That assertion was vacuous
on its first draft: it grepped the whole output for `origin/work`, which the remediation lines print
whether or not the header is truthful, so a hook that named a ref it never compared against passed
it. It now reads the first line only.

## 🖥 Manual Verification

- `./scripts/pre-commit-selftest.sh` → 7 passed, exit 0.
- Every mutant run via `HOOK_PATH=`, so no tracked file is edited to test it; outputs above.
- `./scripts/lessons-check.sh` → `6 entries · 4 guarded · 2 attention-only`, clean.
- The review's own reproductions re-run here: a branch whose earlier commit dropped a file now
  commits freely, and a repo with `branch.<name>.merge` pointing at a deleted tracking ref now
  falls back and refuses instead of passing with a `fatal:` on the terminal.
- `bash -n` on the hook and the selftest.

## Push bypass — `git push --no-verify`

The branch was pushed with `--no-verify`, so the reason is recorded here rather than in a lost
transcript.

The repo's pre-push hook runs `cargo fmt --all --check`, then `cargo clippy --workspace
--all-targets`, then `cargo check --workspace --all-targets`. The first of the three fails on every
branch, including `main`: no `engines/` crate has ever been rustfmt-formatted, so the hook names
`censor-engine`, `fitment-engine`, `image-pipeline`, `pp-telemetry`, `shipping-engine`,
`trust-engine` and `vin-engine` here exactly as it does outside this branch. Because the hook exits
on the first failure, clippy and check did not run either.

None of the three could speak to this PR in any case — it adds two shell scripts, a preflight row
and prose, and touches no Rust. The fix for the gate is a formatting diff across seven crates, which
goes in its own PR with a `.git-blame-ignore-revs` entry rather than inside a guard change. This
note is the record the hook's own message asks for.

## Review round — six findings

A reviewer ran the hook, re-ran both mutants, and posted two Medium and four Low findings against
the PR's first head, this branch's single commit. All six are in this PR; none of them changed what
the hook is for.

| #   | Finding                                                                                                                             | Fix                                                                                                 |
| --- | ----------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| 1 M | the refusal set was "files the branch is missing", not "files this commit deletes" — one deliberate drop refused every later commit | subtract the branch's own deletions since `merge-base`, and say "this tree is missing"              |
| 2 M | the recovery advice, `git reset --hard <upstream>`, deletes the staged files it is rescuing                                         | `stash push -u` → reset → `stash pop`, in the message and in `AGENTS.md` rule 13                    |
| 3 L | this body file was not the body that was posted, and failed the guard                                                               | the file and the PR body are now the same text, and the guard passes on both                        |
| 4 L | a configured-but-missing `@{upstream}` silently disabled the guard                                                                  | trust the ref only once `rev-parse --verify --quiet` resolves it, then fall back to `origin/<name>` |
| 5 L | the selftest never exercised the `origin/<branch>` fallback                                                                         | cases 5 and 6 now do; case 6 fails on the shipped hook                                              |
| 6 N | "Two new files"; there are three                                                                                                    | corrected below                                                                                     |

Findings 1 and 4 both failed in the direction that matters for a guard — 1 refused work it should
have allowed, 4 allowed work it should have refused — and both are now selftest cases run against
the shipped hook to prove the case is not vacuous.

## 🔍 Evidence Provenance

| #   | Claim                                                 | Provenance | Evidence                                                                       |
| --- | ----------------------------------------------------- | ---------- | ------------------------------------------------------------------------------ |
| 1   | a stale base is refused                               | EXECUTED   | selftest case 1, exit 1 with the file named                                    |
| 2   | a deliberate `git rm` still passes                    | EXECUTED   | selftest case 3, exit 0                                                        |
| 3   | `ALLOW_DELETE=1` opens the hatch                      | EXECUTED   | selftest case 2, exit 0                                                        |
| 4   | the selftest can fail                                 | EXECUTED   | guard removed → three cases red, `PASS 4  FAIL 3`                              |
| 5   | the subtraction is load-bearing, not cosmetic         | EXECUTED   | subtraction removed → two cases red, `PASS 5  FAIL 2`                          |
| 9   | an earlier deliberate drop does not poison the branch | EXECUTED   | case 4 green now, red on the shipped hook (`PASS 5  FAIL 2`)                   |
| 10  | a missing upstream ref cannot silence the guard       | EXECUTED   | case 6 green now, red on the shipped hook (`PASS 5  FAIL 2`)                   |
| 11  | the `origin/<branch>` fallback is exercised           | EXECUTED   | case 5, which passes on both versions — coverage, not a regression             |
| 12  | cases 5 and 6 are not the same claim                  | EXECUTED   | three mutations, each red on exactly one of them                               |
| 13  | the message assertion is not vacuous                  | EXECUTED   | the first draft passed a lying-header mutant; narrowed to line 1, now red      |
| 6   | preflight runs the selftest                           | NOT RUN    | the row is added; preflight needs `node_modules`, absent here                  |
| 7   | the four real stale commits would be refused          | DERIVED    | each deleted files present on the remote tip; no run reproduced them           |
| 8   | the pre-push Rust gates pass                          | NOT RUN    | `cargo fmt --all --check` fails on `engines/` in every branch; see Push bypass |

## ✅ Definition of Done — Checklist

- [x] The hook refuses a stale base and allows a deliberate deletion
- [x] Both directions proven by mutation, not asserted
- [x] Every review finding fixed, and the two that could disable the guard now have cases
- [x] The overlapping-case question answered by mutation, not by assertion
- [x] The recovery the message prints does not delete the work it rescues
- [x] Preflight row added next to the other self-tests
- [x] `L-0005` written and `AGENTS.md` rule 13 wired to it
- [ ] Preflight exercised end to end — needs a tree with `node_modules`
- [ ] Server-side equivalent — none exists: hooks are local by construction

## 📐 Independent Plan vs Issue Plan — Alignment Check

No issue. The decision was taken in conversation:

| Decision                                                         | Taken | Shipped                                                          |
| ---------------------------------------------------------------- | ----- | ---------------------------------------------------------------- |
| A local hook, not a wrapper script                               | yes   | yes — `.githooks/pre-commit`                                     |
| Precise rule (subtract intended deletions), not a size threshold | yes   | yes — no threshold anywhere                                      |
| Escape hatch required                                            | yes   | yes — `ALLOW_DELETE=1`, named in the failure message             |
| The rule is "exactly a stale base, and nothing else"             | yes   | no at first — finding 1; true after subtracting branch deletions |

## 🚫 Anti-Scope Compliance

No product code, no dependency, no workflow change. Three new files — `.githooks/pre-commit`,
`scripts/pre-commit-selftest.sh`, this body — one preflight row, one lesson entry, one `AGENTS.md`
rule. `scripts/install-hooks.sh` already picks up every file in `.githooks/`,
so no change was needed there.

## Limits

- **Local only.** The hook runs where `core.hooksPath=.githooks`; a clone that never ran
  `scripts/install-hooks.sh` is unprotected, and `git commit --no-verify` bypasses it.
- **It cannot tell a stale base from a branch deliberately dropping many files** — that is what
  `ALLOW_DELETE=1` is for, and the message says so.
- **`merge-base` is one more thing that can fail.** If it returns nothing — unrelated histories — the
  branch has no divergence to subtract, which is the stricter reading, so the guard refuses rather
  than passes. That direction was chosen deliberately.
- **The push was bypassed.** `--no-verify` skipped fmt, clippy and the workspace check, because
  the first of the three fails on `engines/` regardless of branch. None of the three judges this
  diff, which contains no Rust, but the bypass is recorded rather than assumed harmless.
- **The four real incidents were not replayed.** Rows 7 is `DERIVED`: the reasoning is in `L-0005`,
  but no run of the hook against those commits was captured before they were discarded.
