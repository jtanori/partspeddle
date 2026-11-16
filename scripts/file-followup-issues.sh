#!/usr/bin/env bash
#
# file-followup-issues.sh — create the two follow-up issues for #18 and #20.
#
#   ./scripts/file-followup-issues.sh            # create any that are missing
#   ./scripts/file-followup-issues.sh --dry-run  # show what it would create
#
# Bodies live in docs/issues/ so this needs no paste and no heredoc. The
# creation step is idempotent: an issue whose exact title already exists is
# skipped, so running it twice is safe.
#
# Why a script: the agent token can write pull requests but not issues
# ("Resource not accessible by integration (createIssue)"), so creating them
# needs a locally authenticated gh.
set -uo pipefail

cd "$(git rev-parse --show-toplevel 2>/dev/null)" 2>/dev/null || {
  echo "file-followup-issues: not inside a git repository" >&2
  exit 2
}

PR_BRANCH="arena/34eab051-partspeddle"
DELIVERY_BRANCH="arena/a25f5404-partspeddle"

DRY_RUN=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    -h|--help) sed -n '2,16p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "file-followup-issues: unknown flag $arg (try --help)" >&2; exit 2 ;;
  esac
done

command -v gh >/dev/null 2>&1 || {
  echo "file-followup-issues: gh is not installed" >&2
  exit 2
}

create() {
  title="$1"
  body="$2"
  labels="$3"

  # The bodies live on the PR branch. If they are not in this checkout — a merge
  # that did not happen, or a tree that predates them — read them from origin
  # rather than failing: creating the issue is the point, not the checkout.
  tmp_body=""
  if [ ! -f "$body" ]; then
    for ref in "origin/${PR_BRANCH}" "origin/${DELIVERY_BRANCH}"; do
      if git show "$ref:$body" >/dev/null 2>&1; then
        tmp_body="$(mktemp)"; trap 'rm -f "$tmp_body"' EXIT
        git show "$ref:$body" > "$tmp_body"
        echo "  note    $body taken from $ref"
        body="$tmp_body"
        break
      fi
    done
  fi
  if [ -z "${body:-}" ] || [ ! -f "$body" ]; then
    echo "  FAIL    body file missing: $body (and not on origin)" >&2
    return 1
  fi

  existing="$(gh issue list --state all --limit 200 --json title -q '.[].title' 2>/dev/null \
    | grep -Fx "$title")"
  if [ -n "$existing" ]; then
    echo "  SKIP    already exists: $title"
    return 0
  fi

  if [ "$DRY_RUN" -eq 1 ]; then
    echo "  WOULD   $title   [$labels]"
    return 0
  fi

  url="$(gh issue create --title "$title" --body-file "$body" --label "$labels" 2>&1)"
  case "$url" in
    https://*) echo "  CREATE  $url" ;;
    *) echo "  FAIL    $title: $url" >&2; return 1 ;;
  esac
}

echo "file-followup-issues: $(git rev-parse --short HEAD) on $(git rev-parse --abbrev-ref HEAD)"
failures=0
create \
  "[BUG] profile.ts reads app.prisma instead of the injected repository" \
  "docs/issues/profile-prisma-drift.md" \
  "type:bug,tech:ts,domain:auth,P2-medium" || failures=$((failures + 1))
create \
  "[SECURITY] Measure login timing in a deployed environment" \
  "docs/issues/deployment-login-timing.md" \
  "type:security,tech:ts,blocked:deps,needs:evidence,P2-medium" || failures=$((failures + 1))
create \
  "[BUG] Fitment importer writes listings; the schema maps Listing" \
  "docs/issues/fitment-listings-mapping.md" \
  "type:bug,tech:rust,domain:fitment,P1-high" || failures=$((failures + 1))

echo
if [ "$failures" -gt 0 ]; then
  echo "  ✘ $failures issue(s) not created"
  exit 1
fi
echo "  ✔ done"
