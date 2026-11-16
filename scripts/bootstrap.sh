#!/usr/bin/env bash
#
# bootstrap.sh — the one command that runs the remaining #18/#20 work end to end.
#
#   bash <(git show origin/arena/a25f5404-partspeddle:scripts/bootstrap.sh)
#
#   ./scripts/bootstrap.sh                 # diagnose DB, land + merge PR, file issues
#   ./scripts/bootstrap.sh --apply-db      # also repair the database (creates the
#                                          # test database and runs migrate:deploy)
#   ./scripts/bootstrap.sh --no-merge      # land and push only, do not merge
#   ./scripts/bootstrap.sh --dry-run       # show what would happen
#
# Written as one entry point because the smaller commands cannot be pasted
# safely: this shell is zsh, where an unquoted `#` is an argument rather than a
# comment, and `git show FETCH_HEAD:$f` inside a for-loop body needs quoting that
# a paste can lose. Everything here runs under bash regardless of the caller.
#
# Idempotent: each step skips what is already done.
set -uo pipefail

cd "$(git rev-parse --show-toplevel 2>/dev/null)" 2>/dev/null || {
  echo "bootstrap: run this from inside the repository" >&2
  exit 2
}
ROOT="$(pwd)"
SOURCE="arena/a25f5404-partspeddle"
PR_BRANCH="arena/34eab051-partspeddle"
PR_NUMBER=21

APPLY_DB=0
MERGE=1
DRY_RUN=0
for arg in "$@"; do
  case "$arg" in
    --apply-db) APPLY_DB=1 ;;
    --no-merge) MERGE=0 ;;
    --dry-run) DRY_RUN=1 ;;
    -h|--help) sed -n '2,20p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "bootstrap: unknown flag $arg (try --help)" >&2; exit 2 ;;
  esac
done

step() { printf '\n\033[1m▸ %s\033[0m\n' "$1"; }
ok()   { printf '  \033[32m✔\033[0m %s\n' "$1"; }
bad()  { printf '  \033[31m✘\033[0m %s\n' "$1" >&2; }
note() { printf '  · %s\n' "$1"; }

echo "bootstrap: $(git rev-parse --short HEAD) on $(git rev-parse --abbrev-ref HEAD)"
echo "bootstrap: $ROOT"

step "fetch"
git fetch -q origin '+refs/heads/*:refs/remotes/origin/*' || { bad "fetch failed"; exit 1; }
git rev-parse --verify --quiet "origin/$SOURCE" >/dev/null || { bad "origin/$SOURCE missing"; exit 1; }
ok "origin/$SOURCE at $(git rev-parse --short "origin/$SOURCE")"

step "tools"
for f in scripts/land-pr21.sh scripts/repair-db.sh scripts/file-followup-issues.sh; do
  if git show "origin/$SOURCE:$f" > "$f" 2>/dev/null; then
    chmod +x "$f"
    ok "$f"
  else
    bad "cannot read $f from origin/$SOURCE"
    exit 1
  fi
done

step "database"
if [ ! -f .env ]; then
  note "no .env — skipping (cp .env.example .env, then re-run with --apply-db)"
elif ! command -v docker >/dev/null 2>&1; then
  note "docker not on PATH — skipping"
elif [ "$APPLY_DB" -eq 1 ]; then
  if [ "$DRY_RUN" -eq 1 ]; then note "would run repair-db.sh --apply"; else ./scripts/repair-db.sh --apply || note "database still inconsistent — see output above"; fi
else
  ./scripts/repair-db.sh || note "database inconsistent; re-run with --apply-db to fix"
fi

step "land the delivery on $PR_BRANCH"
if [ "$DRY_RUN" -eq 1 ]; then
  ./scripts/land-pr21.sh --dry-run
elif [ "$MERGE" -eq 1 ]; then
  ./scripts/land-pr21.sh --merge || { bad "landing failed — nothing was merged"; exit 1; }
else
  ./scripts/land-pr21.sh || { bad "landing failed"; exit 1; }
fi

step "file the follow-up issues"
if [ "$DRY_RUN" -eq 1 ]; then
  ./scripts/file-followup-issues.sh --dry-run
else
  ./scripts/file-followup-issues.sh || note "issues not created — see above"
fi

printf '\n\033[1mbootstrap done\033[0m\n'
