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

Compare the staged tree with the upstream branch, then **subtract the deletions the commit
intends** — the ones visible against `HEAD`, which is what `git rm` produces. What remains is the
set of files the upstream still has and the commit does not: exactly a stale base, and nothing else.

| Situation                       | Deletions vs upstream | Deletions vs HEAD | Result                        |
| ------------------------------- | --------------------- | ----------------- | ----------------------------- |
| stale base + a new file         | 1..n                  | 0                 | **refused**                   |
| `git rm file` on a current base | 1                     | 1                 | allowed                       |
| branch with no upstream         | —                     | —                 | allowed, no comparison exists |

`ALLOW_DELETE=1` covers the deliberate case.

## 🧪 Test Evidence

```
$ ./scripts/pre-commit-selftest.sh
  ✓ refuses a tree that drops a file the upstream has
  ✓ ALLOW_DELETE=1 lets a deliberate deletion through
  ✓ allows a deliberate git rm
  ✓ stays silent when the branch has no upstream

PASS 4  FAIL 0
```

The first version of this fixture passed case 1 while testing nothing: the temp repo had no
configured remote, so `origin/main` was not a remote-tracking branch, the hook found no upstream
and correctly stayed silent. The fixture was the defect. It now adds a remote before setting
tracking, and case 1 fails if the hook stops refusing.

## Negative control

Two mutations of the hook itself, each run through the same selftest:

```
revert -> the subtraction (deletions vs upstream, unfiltered)
  ✓ refuses a tree that drops a file the upstream has
  ✘ expected exit 0 on a git rm, got 1
PASS 3  FAIL 1

revert -> the whole guard (hook exits 0)
  ✘ expected exit 1 on a stale base, got 0
  ✓ allows a deliberate git rm
PASS 3  FAIL 1
```

Removing the subtraction makes the hook refuse ordinary deletions — the noise that gets a guard
deleted. Removing the guard makes it accept a stale base. The selftest notices both.

## 🖥 Manual Verification

- `./scripts/pre-commit-selftest.sh` → 4 passed, exit 0.
- Both mutants applied in `/tmp`, run, and reverted; outputs above.
- `./scripts/lessons-check.sh` → `5 entries · 3 guarded · 2 attention-only`, clean.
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

## 🔍 Evidence Provenance

| #   | Claim                                         | Provenance | Evidence                                                                       |
| --- | --------------------------------------------- | ---------- | ------------------------------------------------------------------------------ |
| 1   | a stale base is refused                       | EXECUTED   | selftest case 1, exit 1 with the file named                                    |
| 2   | a deliberate `git rm` still passes            | EXECUTED   | selftest case 3, exit 0                                                        |
| 3   | `ALLOW_DELETE=1` opens the hatch              | EXECUTED   | selftest case 2, exit 0                                                        |
| 4   | the selftest can fail                         | EXECUTED   | guard removed → case 1 red, `PASS 3  FAIL 1`                                   |
| 5   | the subtraction is load-bearing, not cosmetic | EXECUTED   | subtraction removed → case 3 red, `PASS 3  FAIL 1`                             |
| 6   | preflight runs the selftest                   | NOT RUN    | the row is added; preflight needs `node_modules`, absent here                  |
| 7   | the four real stale commits would be refused  | DERIVED    | each deleted files present on the remote tip; no run reproduced them           |
| 8   | the pre-push Rust gates pass                  | NOT RUN    | `cargo fmt --all --check` fails on `engines/` in every branch; see Push bypass |

## ✅ Definition of Done — Checklist

- [x] The hook refuses a stale base and allows a deliberate deletion
- [x] Both directions proven by mutation, not asserted
- [x] Preflight row added next to the other self-tests
- [x] `L-0005` written and `AGENTS.md` rule 13 wired to it
- [ ] Preflight exercised end to end — needs a tree with `node_modules`
- [ ] Server-side equivalent — none exists: hooks are local by construction

## 📐 Independent Plan vs Issue Plan — Alignment Check

No issue. The decision was taken in conversation:

| Decision                                                         | Taken | Shipped                                              |
| ---------------------------------------------------------------- | ----- | ---------------------------------------------------- |
| A local hook, not a wrapper script                               | yes   | yes — `.githooks/pre-commit`                         |
| Precise rule (subtract intended deletions), not a size threshold | yes   | yes — no threshold anywhere                          |
| Escape hatch required                                            | yes   | yes — `ALLOW_DELETE=1`, named in the failure message |

## 🚫 Anti-Scope Compliance

No product code, no dependency, no workflow change. Two new files, one preflight row, one lesson
entry, one `AGENTS.md` rule. `scripts/install-hooks.sh` already picks up every file in `.githooks/`,
so no change was needed there.

## Limits

- **Local only.** The hook runs where `core.hooksPath=.githooks`; a clone that never ran
  `scripts/install-hooks.sh` is unprotected, and `git commit --no-verify` bypasses it.
- **It cannot tell a stale base from a branch deliberately dropping many files** — that is what
  `ALLOW_DELETE=1` is for, and the message says so.
- **The push was bypassed.** `--no-verify` skipped fmt, clippy and the workspace check, because
  the first of the three fails on `engines/` regardless of branch. None of the three judges this
  diff, which contains no Rust, but the bypass is recorded rather than assumed harmless.
- **The four real incidents were not replayed.** Rows 7 is `DERIVED`: the reasoning is in `L-0005`,
  but no run of the hook against those commits was captured before they were discarded.
