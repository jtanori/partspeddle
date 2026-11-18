#!/usr/bin/env bash
#
# verify-run.sh — one command for the whole runtime verification of the profile
# work: the suite once, then each mutation, then a summary.
#
# Why this exists: the run is a baseline plus two mutants plus two reverts, and a
# step skipped by hand is a claim made without evidence (`docs/LESSONS.md` L-0003).
# A mutant measured against an already-red suite proves nothing either, so this
# script refuses to read one — the baseline has to be green first.
#
#   ./scripts/verify-run.sh                # baseline + M2 + M3, full suite
#   VERBOSE=1 ./scripts/verify-run.sh      # stream the test output instead of tailing it
#   SKIP_MUTANTS=1 ./scripts/verify-run.sh # baseline only
#
# Roughly 16 minutes on a cold image: baseline ~8, each mutant ~4. Every phase is
# logged under `.git/verify-run/` and the summary is repeated at the end, so an
# interrupted run still says where it stopped.
#
# It changes nothing that survives: each patch is applied, run, and reverted, and
# a trap reverts the patch if the run is interrupted.
#
# Exit codes: 0 = baseline green and both mutants noticed, 1 = a claim failed,
# 2 = cannot run here (dirty tree, no node_modules, no Docker, missing patch).
# 2 is never a pass.
set -uo pipefail

ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || {
  echo "not inside a git repository" >&2
  exit 2
}
cd "$ROOT" || exit 2

REPO_FILE='services/auth-service/src/services/prisma-repository.ts'
SERVICE='services/auth-service'
LOGDIR="$ROOT/$(git rev-parse --git-dir)/verify-run"
rm -rf "$LOGDIR"
mkdir -p "$LOGDIR" || exit 2

# The two files a mutation can discriminate. `registration.test.ts` is
# deliberately excluded: it starts its own container and says nothing about the
# repository method, so including it would add two minutes per mutant for nothing.
MUTANT_TARGETS='tests/unit/prisma-repository.test.ts tests/integration/profile.test.ts'

PHASES=""
PROBLEMS=0
APPLIED=''
LAST_SECS=0

say() {
  printf '%s\n' "$*"
  printf '%s\n' "$*" >>"$LOGDIR/summary.log"
}

restore() {
  if [ -n "$APPLIED" ]; then
    git checkout -- "$REPO_FILE" 2>/dev/null || true
  fi
}
trap restore EXIT

# run_phase <name> <logfile> <command...>
# Streams with VERBOSE=1, otherwise logs and shows the tail.
run_phase() {
  name="$1"
  log="$LOGDIR/$2"
  shift 2
  printf '\n▸ %s\n' "$name"
  start=$(date +%s)
  if [ "${VERBOSE:-0}" = "1" ]; then
    "$@" 2>&1 | tee "$log"
    rc=$?
  else
    "$@" >"$log" 2>&1
    rc=$?
    tail -n 12 "$log" | sed 's/^/  | /'
  fi
  LAST_SECS=$(( $(date +%s) - start ))
  return "$rc"
}

# summary_line <logfile> — the counts vitest prints, without the noise.
counts() {
  {
    grep -E '^ *Test Files +' "$1" | tail -1
    grep -E '^ *Tests +' "$1" | tail -1
  } | tr -s ' ' | sed 's/^ //'
}

failing_lines() {
  grep -E '(^ *FAIL |AssertionError|Error: |expected )' "$1" | head -10 | sed 's/^ */  · /'
}

record() {
  # phase | verdict | detail
  PHASES="$PHASES$1|$2|$3
"
}

# --- preconditions ----------------------------------------------------------
say "── verify-run ─────────────────────────────────────────────"
say "branch : $(git rev-parse --abbrev-ref HEAD)"
say "head   : $(git log --oneline -1)"
say "log    : $LOGDIR"

# The revert touches exactly one file, so that file is what must be clean. Other
# changes are named and left alone rather than treated as a blocker.
if [ -n "$(git status --porcelain -- "$REPO_FILE")" ]; then
  say "✘ $REPO_FILE has uncommitted changes, and the mutants are reverted with"
  say "  \`git checkout --\` on that file — it would take them with it."
  exit 2
fi
other="$(git status --porcelain | grep -v "$REPO_FILE" || true)"
if [ -n "$other" ]; then
  say "note: the tree has other changes; this run leaves them untouched"
  printf '%s\n' "$other" | head -5 | sed 's/^/    /'
fi

if [ ! -x "$SERVICE/node_modules/.bin/vitest" ]; then
  say "✘ $SERVICE/node_modules is missing. Run:"
  say "    pnpm install --frozen-lockfile"
  exit 2
fi

if ! command -v docker >/dev/null 2>&1; then
  say "✘ docker is not on PATH, so the integration suite cannot start a container."
  say "  Start Docker Desktop, or run with RUN_INTEGRATION unset to prove nothing."
  exit 2
fi

if [ "${SKIP_MUTANTS:-0}" != "1" ]; then
  for p in scripts/mutations/m2-drop-p2025-catch.patch scripts/mutations/m3-language-in-profile-update.patch; do
    if [ ! -f "$p" ]; then
      say "✘ missing $p — this branch predates the mutants. They arrive with"
      say "  \`git cherry-pick c2dacbb\` on test/db-profile."
      exit 2
    fi
  done
fi

# --- phase 0: the client, because a stale one fails in a way that reads wrong --
if run_phase "prisma client" "0-generate.log" pnpm --filter @partspeddle/db generate; then
  record "generate" "ok" "$(tail -1 "$LOGDIR/0-generate.log" | cut -c1-60)"
else
  say "✘ prisma generate failed; nothing below can be trusted"
  record "generate" "FAIL" "see 0-generate.log"
  exit 1
fi

# --- phase 1: the baseline ---------------------------------------------------
if run_phase "baseline: full auth-service suite (RUN_INTEGRATION=1)" "1-baseline.log" \
  env RUN_INTEGRATION=1 pnpm --filter @partspeddle/auth-service test; then
  record "baseline" "GREEN" "$(counts "$LOGDIR/1-baseline.log" | tr '\n' ' ') ${LAST_SECS}s"
  BASELINE_OK=1
else
  record "baseline" "RED" "$(counts "$LOGDIR/1-baseline.log" | tr '\n' ' ') ${LAST_SECS}s"
  BASELINE_OK=0
  PROBLEMS=$((PROBLEMS + 1))
  say ""
  say "✘ the baseline is red, so the mutants below prove nothing: a suite that is"
  say "  already failing cannot show that a mutation was noticed. Not running them."
  failing_lines "$LOGDIR/1-baseline.log"
fi

# --- phases 2 and 3: the mutants --------------------------------------------
# Each mutant must turn the suite red. A green run is the finding: it means the
# claim the mutant tests was never tested.
if [ "${SKIP_MUTANTS:-0}" = "1" ]; then
  record "M2" "SKIPPED" "SKIP_MUTANTS=1"
  record "M3" "SKIPPED" "SKIP_MUTANTS=1"
elif [ "$BASELINE_OK" -eq 0 ]; then
  record "M2" "SKIPPED" "baseline red"
  record "M3" "SKIPPED" "baseline red"
else
  mutant() {
    id="$1"
    patch="$2"
    expect="$3"
    log="$LOGDIR/$4"

    if ! git apply --check "$patch" 2>"$log"; then
      say "✘ $id: $patch does not apply to this tree"
      sed 's/^/    /' "$log"
      record "$id" "ERROR" "patch does not apply"
      PROBLEMS=$((PROBLEMS + 1))
      return
    fi
    git apply "$patch" || {
      record "$id" "ERROR" "git apply failed"
      PROBLEMS=$((PROBLEMS + 1))
      return
    }
    APPLIED=1

    if run_phase "$id: $expect" "$(basename "$log")" \
      env RUN_INTEGRATION=1 pnpm --dir "$SERVICE" exec vitest run $MUTANT_TARGETS; then
      # green under a mutant
      record "$id" "NOT NOTICED" "$(counts "$log" | tr '\n' ' ') ${LAST_SECS}s"
      say ""
      say "✘ $id left the suite green. The behaviour it removes is not tested."
      PROBLEMS=$((PROBLEMS + 1))
    else
      record "$id" "RED (expected)" "$(counts "$log" | tr '\n' ' ') ${LAST_SECS}s"
      say ""
      say "✔ $id noticed — the failing assertions:"
      failing_lines "$log"
    fi

    git checkout -- "$REPO_FILE" || {
      say "✘ could not revert $REPO_FILE — check it by hand before committing anything"
      PROBLEMS=$((PROBLEMS + 1))
    }
    APPLIED=''
    if ! git diff --quiet -- "$REPO_FILE"; then
      say "✘ $REPO_FILE is still modified after the revert"
      PROBLEMS=$((PROBLEMS + 1))
    fi
  }

  mutant "M2" scripts/mutations/m2-drop-p2025-catch.patch \
    "P2025 catch removed: a missing row must become 500, not 404" "2-m2.log"
  mutant "M3" scripts/mutations/m3-language-in-profile-update.patch \
    "preferredLang folded into the profile update: Prisma rejects the argument" "3-m3.log"
fi

# --- summary ----------------------------------------------------------------
say ""
say "── summary ────────────────────────────────────────────────"
printf '%s' "$PHASES" | while IFS='|' read -r phase verdict detail; do
  [ -n "$phase" ] || continue
  printf '  %-10s %-14s %s\n' "$phase" "$verdict" "$detail"
done | tee -a "$LOGDIR/summary.log"

say ""
tracked="$(git status --porcelain --untracked-files=no)"
untracked_count="$(git status --porcelain | grep -c '^??' || true)"
say "tree: $(if [ -z "$tracked" ]; then echo "no tracked changes"; else echo "DIRTY"; fi) (+${untracked_count} untracked) · branch: $(git rev-parse --abbrev-ref HEAD) · head: $(git rev-parse --short HEAD)"
say "logs: $LOGDIR"
say "paste this block into the PR body, with the tail of each phase log."

if [ "$PROBLEMS" -gt 0 ]; then
  say "✘ $PROBLEMS claim(s) failed — see the phases above"
  exit 1
fi
if [ "${SKIP_MUTANTS:-0}" = "1" ]; then
  say "✔ baseline green and tree restored; mutants skipped on request, so their claims are NOT RUN"
else
  say "✔ baseline green, both mutants noticed, tree restored"
fi
exit 0
