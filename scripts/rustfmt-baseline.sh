#!/usr/bin/env bash
#
# rustfmt-baseline.sh — make the first gate in `.githooks/pre-push` pass, and
# record that it failed before it passed.
#
# Why this exists: `pre-push` runs `cargo fmt --all --check`, then clippy, then
# `cargo check`. No file under `engines/` had ever been through rustfmt, so the
# first of the three could not pass on any branch — it failed for the first time
# the day a toolchain appeared, blocking two branches that contain no Rust. The
# run is a sequence (before-state, reformat, idempotency, negative control,
# ignore-revs, gates) and sequences done by hand lose steps. This one asserts
# each step rather than describing it.
#
#   ./scripts/rustfmt-baseline.sh                 # cut the commits, local only
#   RUSTFMT_CARGO=/opt/homebrew/bin/cargo ./...   # a specific cargo binary
#   SKIP_GATES=1 ./scripts/rustfmt-baseline.sh    # skip the slow clippy/check run
#
# It never pushes. Exit codes: 0 = branch ready to review, 1 = a step failed
# (the log says which), 2 = cannot run here (no cargo, dirty tree, already
# formatted, or on `main`). 2 is never a pass.
set -uo pipefail

CARGO="${RUSTFMT_CARGO:-cargo}"
ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || {
  echo "not inside a git repository" >&2
  exit 2
}
cd "$ROOT" || exit 2

LOG="${LOG_FILE:-$(git rev-parse --git-dir)/rustfmt-baseline.log}"
: >"$LOG" || {
  echo "cannot write $LOG" >&2
  exit 2
}

say() {
  printf '%s\n' "$*" | tee -a "$LOG"
}

# Run a command, tee it, and return its status (pipefail makes the status the
# command's, not tee's — the defect L-0006 records).
run() {
  printf '\n$ %s\n' "$*" | tee -a "$LOG"
  "$@" 2>&1 | tee -a "$LOG"
  return $?
}

restore() {
  if [ -n "${CONTROL_FILE:-}" ] && [ -f "${CONTROL_BACKUP:-}" ]; then
    cp "$CONTROL_BACKUP" "$CONTROL_FILE" 2>/dev/null || true
  fi
  if [ -f "${CONTROL_BACKUP:-}" ]; then rm -f "$CONTROL_BACKUP"; fi
}
trap restore EXIT

# --- preconditions ----------------------------------------------------------
command -v "$CARGO" >/dev/null 2>&1 || {
  say "✘ $CARGO not found — run this where the toolchain is installed"
  exit 2
}

branch="$(git rev-parse --abbrev-ref HEAD)"
if [ "$branch" = "main" ]; then
  say "✘ refusing to reformat on main; cut a branch first"
  exit 2
fi

dirty="$(git status --porcelain)"
if [ -n "$dirty" ]; then
  say "✘ the working tree is not clean: the reformat commit would capture it too"
  printf '%s\n' "$dirty" | tee -a "$LOG"
  exit 2
fi

say "▸ branch $branch · $(git rev-parse --short HEAD) · $("$CARGO" --version 2>&1)"
say "  log: $LOG"

# --- 1. the before-state, which is the whole point --------------------------
if run "$CARGO" fmt --all --check; then
  say ""
  say "✘ the tree is already formatted — nothing to do."
  say "  Either this branch already carries the baseline, or it is the wrong branch."
  exit 2
fi
say ""
say "✔ before: fmt --all --check failed, as it does on every branch without the baseline"

# --- 2. reformat, and prove the diff is only the reformat -------------------
run "$CARGO" fmt --all || {
  say "✘ cargo fmt itself failed"
  exit 1
}

untracked="$(git status --porcelain | grep '^??' || true)"
if [ -n "$untracked" ]; then
  say "✘ fmt left untracked files behind:"
  printf '%s\n' "$untracked" | tee -a "$LOG"
  exit 1
fi

changed="$(git diff --name-only | wc -l | tr -d ' ')"
outside="$(git diff --name-only | grep -v '^engines/' || true)"
if [ "$changed" -eq 0 ]; then
  say "✘ --check failed but fmt changed nothing; the two disagree"
  exit 1
fi
if [ -n "$outside" ]; then
  say "✘ files outside engines/ changed:"
  printf '%s\n' "$outside" | tee -a "$LOG"
  exit 1
fi
say ""
say "✔ reformatted $changed file(s):"
git diff --stat | tail -1 | tee -a "$LOG"

# rustfmt adds trailing commas, so some files differ beyond whitespace. That is
# expected and is listed rather than hidden — a semantic change would be a
# rustfmt bug and must be visible in review.
nonspace="$(git diff -w --name-only | wc -l | tr -d ' ')"
say "  $nonspace of them differ beyond whitespace (trailing commas and line joins):"
git diff -w --name-only | sed 's/^/    /' | tee -a "$LOG"

git add -A engines || exit 1
if ! git diff --cached --quiet; then
  git commit -q \
    -m "style(rust): run rustfmt over engines/ for the first time" \
    -m "Mechanical only: the output of \`cargo fmt --all\` on the 1.99.1 toolchain
that rust-toolchain.toml pins. No logic, no renames, no module moves.

This is the baseline that \`.githooks/pre-push\` has always required and never
had: the hook's first gate is \`cargo fmt --all --check\`, which failed on every
branch, including main, because no file under engines/ had been formatted. Two
branches were pushed with --no-verify before it landed." || exit 1
  say ""
  say "✔ commit A: $(git rev-parse --short HEAD) — the mechanical diff"
else
  say "✘ nothing staged after fmt; refusing to continue"
  exit 1
fi

# --- 3. idempotency ---------------------------------------------------------
run "$CARGO" fmt --all || exit 1
if git diff --quiet; then
  say "✔ idempotent: a second fmt changed nothing"
else
  say "✘ a second cargo fmt produced changes — the first commit is incomplete"
  git diff --stat | tee -a "$LOG"
  exit 1
fi

# --- 4. negative control: the check still bites -----------------------------
CONTROL_FILE="$(git ls-files engines | grep '\.rs$' | head -1)"
[ -n "$CONTROL_FILE" ] || {
  say "✘ no .rs file under engines/ to perturb"
  exit 1
}
CONTROL_BACKUP="$(mktemp)" || exit 1
cp "$CONTROL_FILE" "$CONTROL_BACKUP"
printf '\nfn  deliberately_unformatted ( ) ->usize{1}\n' >>"$CONTROL_FILE"
if run "$CARGO" fmt --all --check; then
  say "✘ the negative control passed — the check no longer notices bad formatting"
  restore
  exit 1
fi
control_name="$CONTROL_FILE"
restore
CONTROL_FILE=""
if ! git diff --quiet; then
  say "✘ the control file was not restored cleanly"
  exit 1
fi
say ""
say "✔ negative control: appending an unformatted fn to $control_name turned the check red again"

# --- 5. the ignore-revs entry ----------------------------------------------
# A file cannot cite the commit that creates it, so this is its own commit.
sha="$(git rev-parse HEAD)"
{
  printf '%s\n' "# Revisions that reformat the tree without changing it."
  printf '%s\n' "#"
  printf '%s\n' "# git blame skips them when the file is configured:"
  printf '%s\n' "#   git config blame.ignoreRevsFile .git-blame-ignore-revs"
  printf '%s\n' "#"
  printf '%s\n' "# One entry so far. A commit cannot cite itself, which is why this file"
  printf '%s\n' "# arrives in a commit of its own."
  printf '\n%s\n' "$sha"
} >.git-blame-ignore-revs
git add .git-blame-ignore-revs || exit 1
git commit -q -m "chore: skip the rustfmt baseline commit in git blame" \
  -m "$sha is the mechanical reformat. \`git config blame.ignoreRevsFile
.git-blame-ignore-revs\` makes blame step over it (CONTRIBUTING says so)." || exit 1
say "✔ commit B: $(git rev-parse --short HEAD) — .git-blame-ignore-revs cites $sha"

# --- 6. the gate this branch exists to unblock ------------------------------
gates_rc=0
if [ "${SKIP_GATES:-0}" = "1" ]; then
  say ""
  say "– gates SKIPPED by SKIP_GATES=1; pre-push NOT RUN"
else
  say ""
  say "▸ running .githooks/pre-push — fmt should pass now, clippy and check run for"
  say "  the first time in this repository's history. This needs network on a cold"
  say "  target dir and can take several minutes."
  run bash .githooks/pre-push
  gates_rc=$?
  say ""
  # The hook SKIPs itself when `cargo` is not on *its* PATH and exits 0. That is
  # a green that means nothing (L-0003), and RUSTFMT_CARGO does not reach it.
  if grep -q 'pre-push SKIP' "$LOG"; then
    say "– pre-push SKIPPED itself: cargo was not on the hook's PATH, so fmt, clippy"
    say "  and check are NOT RUN. Nothing here proves the gate passes."
    gates_rc=1
  elif [ "$gates_rc" -eq 0 ]; then
    say "✔ pre-push passed: all three Rust gates are green for the first time"
  else
    say "✘ pre-push stopped with status $gates_rc — read the log above."
    say "  fmt passing and clippy failing is a real finding: report it in the PR"
    say "  body, do not fix it here."
  fi
fi

say ""
say "── summary ─────────────────────────────────────────────"
git log --oneline -3 | tee -a "$LOG"
say ""
say "nothing was pushed. The commits are local on $branch."
say "full log: $LOG"
say "evidence to paste into the PR body: everything above, plus \`git diff --stat\`"
say "for commit $(git rev-parse --short HEAD~1)."
[ "$gates_rc" -eq 0 ] || exit 1
exit 0
