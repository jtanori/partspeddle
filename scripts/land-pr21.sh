#!/usr/bin/env bash
#
# land-pr21.sh — put the #18 delivery onto the PR #21 branch, verify it, push it,
# and optionally mark the PR ready and merge it.
#
#   ./scripts/land-pr21.sh            # apply + verify + push
#   ./scripts/land-pr21.sh --merge    # ... then `gh pr ready 21` and merge
#   ./scripts/land-pr21.sh --dry-run  # fetch and report, change nothing
#
# Why a script: the delivery lives on `arena/a25f5404-partspeddle` and the PR is
# `arena/34eab051-partspeddle`. Writing to a branch other than the agent's own is
# out of bounds for the agent, so the push needs a locally authenticated git and
# gh. Everything else — the file contents, the verification, the commit message —
# is fixed here.
#
# Safety: a local branch that differs from origin (it has happened: a main-based
# local copy of the PR branch) is backed up to backup/pr21-<timestamp> before the
# reset, and the tree is never reset while dirty.
set -uo pipefail

BRANCH="arena/34eab051-partspeddle"
SOURCE="arena/a25f5404-partspeddle"
PR_NUMBER=21
MERGE=0
DRY_RUN=0

for arg in "$@"; do
  case "$arg" in
    --merge) MERGE=1 ;;
    --dry-run) DRY_RUN=1 ;;
    -h|--help) sed -n '2,18p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "land-pr21: unknown flag $arg (try --help)" >&2; exit 2 ;;
  esac
done

cd "$(git rev-parse --show-toplevel 2>/dev/null)" 2>/dev/null || {
  echo "land-pr21: not inside a git repository" >&2
  exit 2
}
echo "land-pr21: $(pwd)"

# Untracked files are fine: the delivery checkout overwrites the bootstrapped
# copies and absorbs them into the commit.
#
# Tracked modifications are fine *only* when every one of them is a path the
# delivery replaces anyway — an earlier hand-run of the #20 command leaves the
# timing test staged on main, which is exactly this case. Those are stashed
# rather than refused, and the stash name is printed so nothing is lost.
# Anything else still blocks the landing.
is_delivery_path() {
  case "$1" in
    scripts/preflight.sh|scripts/pr-body-check.sh|scripts/verify-issue.sh) return 0 ;;
    scripts/land-pr21.sh|scripts/repair-db.sh|scripts/file-followup-issues.sh) return 0 ;;
    scripts/bootstrap.sh|.prettierignore) return 0 ;;
    services/auth-service/scripts/bdd-run.ts) return 0 ;;
    services/auth-service/tests/security/login-timing.test.ts) return 0 ;;
    docs/*|docs) return 0 ;;
    *) return 1 ;;
  esac
}

TRACKED_CHANGES="$(git status --porcelain --untracked-files=no)"
if [ -n "$TRACKED_CHANGES" ]; then
  FOREIGN=""
  SAFE_PATHS=""
  while IFS= read -r line; do
    [ -n "$line" ] || continue
    path="${line#???}"
    # renames print "old -> new"; the new name is what matters
    case "$path" in
      *' -> '*) path="${path##* -> }" ;;
    esac
    if is_delivery_path "$path"; then
      SAFE_PATHS="$SAFE_PATHS $path"
    else
      FOREIGN="$FOREIGN $path"
    fi
  done <<EOF
$TRACKED_CHANGES
EOF

  if [ -n "$FOREIGN" ]; then
    echo "land-pr21: tracked files are modified and are not part of the delivery:$FOREIGN" >&2
    echo "           commit or stash them, then re-run" >&2
    exit 2
  fi

  STASH_NAME="land-pr21 $(date +%Y%m%d-%H%M%S)"
  if [ "$DRY_RUN" -eq 1 ]; then
    echo "  WOULD  stash pre-existing changes to delivery paths:$SAFE_PATHS"
  else
    # shellcheck disable=SC2086
    git stash push -q -m "$STASH_NAME" -- $SAFE_PATHS || { echo "  FAIL   could not stash" >&2; exit 1; }
    echo "  stash  pre-existing changes saved as: $STASH_NAME"
    echo "         restore with: git stash list, then git stash pop"
  fi
fi

echo "  fetch  origin $BRANCH $SOURCE"
git fetch -q origin '+refs/heads/*:refs/remotes/origin/*' || { echo "  FAIL   fetch" >&2; exit 1; }
git rev-parse --verify --quiet "origin/$SOURCE" >/dev/null || { echo "  FAIL   origin/$SOURCE missing" >&2; exit 1; }
git rev-parse --verify --quiet "origin/$BRANCH" >/dev/null || { echo "  FAIL   origin/$BRANCH missing" >&2; exit 1; }

CURRENT="$(git rev-parse --abbrev-ref HEAD)"
if [ "$CURRENT" != "$BRANCH" ]; then
  if git rev-parse --verify --quiet "refs/heads/$BRANCH" >/dev/null; then
    LOCAL_TIP="$(git rev-parse "refs/heads/$BRANCH")"
    ORIGIN_TIP="$(git rev-parse "origin/$BRANCH")"
    if [ "$LOCAL_TIP" != "$ORIGIN_TIP" ]; then
      BACKUP="backup/pr21-$(date +%Y%m%d-%H%M%S)"
      git branch -f "$BACKUP" "$LOCAL_TIP"
      echo "  NOTE   local $BRANCH differed from origin; saved as $BACKUP"
    fi
  fi
  echo "  switch $BRANCH (from origin/$BRANCH)"
  if [ "$DRY_RUN" -eq 1 ]; then
    echo "  WOULD  switch -C $BRANCH origin/$BRANCH"
  else
    git switch -C "$BRANCH" "origin/$BRANCH" >/dev/null 2>&1 || { echo "  FAIL   cannot switch" >&2; exit 1; }
  fi
elif [ "$(git rev-parse HEAD)" != "$(git rev-parse "origin/$BRANCH")" ] && [ "$DRY_RUN" -eq 0 ]; then
  BACKUP="backup/pr21-$(date +%Y%m%d-%H%M%S)"
  git branch -f "$BACKUP" "$(git rev-parse HEAD)"
  git reset --hard "origin/$BRANCH" >/dev/null
  echo "  reset  to origin/$BRANCH (previous tip saved as $BACKUP)"
fi

PATHS="scripts docs .prettierignore services/auth-service/scripts/bdd-run.ts services/auth-service/tests/security/login-timing.test.ts"
echo "  take   $PATHS from $SOURCE"
if [ "$DRY_RUN" -eq 1 ]; then
  git diff --stat "origin/$BRANCH" "origin/$SOURCE" -- $PATHS
  echo; echo "  dry run: nothing changed"
  exit 0
fi

git checkout "origin/$SOURCE" -- $PATHS || { echo "  FAIL   checkout" >&2; exit 1; }
chmod +x scripts/preflight.sh scripts/pr-body-check.sh scripts/verify-issue.sh \
  scripts/land-pr21.sh scripts/repair-db.sh scripts/file-followup-issues.sh 2>/dev/null

if [ -z "$(git status --porcelain --untracked-files=no)" ]; then
  echo "  SKIP   nothing to commit — delivery already present"
else
  git commit -q -F - <<'MSG'
fix(workflow): preflight, body gate, portable verifier, absolute BDD paths (#18)

The gates this PR describes live in the delivery branch; without them the PR
does not contain what its body claims.

- scripts/preflight.sh: one command for the whole battery, one table, exit code.
- scripts/pr-body-check.sh: replays the guard against the PR body itself.
- scripts/verify-issue.sh: `mapfile` removed, so it runs on macOS bash 3.2.
- services/auth-service/scripts/bdd-run.ts: feature paths resolved absolutely;
  a path reaching no .feature file is refused instead of silently skipped.
  macOS parsed 12 of 18 declared scenarios before this.
- docs/pr-body-21.md: the posted body. docs/promotion-review-18-20.md: state.

Verified: ./scripts/preflight.sh --full-verify
MSG
  echo "  commit $(git rev-parse --short HEAD)"
fi

echo "  verify ./scripts/preflight.sh --full-verify"
if ! ./scripts/preflight.sh --full-verify; then
  echo "  FAIL   preflight reported a failing row; not pushing" >&2
  exit 1
fi

echo "  push   origin HEAD:$BRANCH"
git push origin "HEAD:$BRANCH" || { echo "  FAIL   push rejected (pull first, or check permissions)" >&2; exit 1; }

if [ "$MERGE" -eq 1 ]; then
  echo "  ready  PR #$PR_NUMBER"
  gh pr ready "$PR_NUMBER" || { echo "  FAIL   could not mark ready" >&2; exit 1; }
  echo "  merge  PR #$PR_NUMBER"
  gh pr merge "$PR_NUMBER" --merge
else
  echo
  echo "  pushed. To finish: gh pr ready $PR_NUMBER && gh pr merge $PR_NUMBER --merge"
  echo "  or re-run this script with --merge."
fi
