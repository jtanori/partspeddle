#!/usr/bin/env bash
#
# pr-body-check.sh — replay the Workflow Guard against a PR body and fail on any
# warning it would emit.
#
#   ./scripts/pr-body-check.sh                          # PR #21 of this repo, via gh
#   PR_NUMBER=42 ./scripts/pr-body-check.sh             # another PR
#   BODY_FILE=/tmp/body.md ./scripts/pr-body-check.sh   # offline, no gh needed
#
# Why this exists (Issue #18, Pass 1 precondition): the PR body is authored by
# hand, and twice this PR was posted with warnings the guard would have raised
# on it. Reading the YAML and imagining what it will say is not a check; this
# extracts the real `pr_guard` run block from the workflow — the same extraction
# scripts/guard-selftest.sh uses — and executes it, so it cannot drift from what
# CI's pr_guard job would say.
#
# Exit codes: 0 = no warnings, 1 = warnings, 2 = cannot check (no body, no gh,
# malformed workflow). 2 is never a pass.
set -uo pipefail

ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || {
  echo "not inside a git repository" >&2
  exit 2
}
cd "$ROOT"

WF=.github/workflows/workflow-guard.yml
[ -f "$WF" ] || {
  echo "missing $WF" >&2
  exit 2
}

TMP="$(mktemp -d)" || {
  echo "mktemp failed" >&2
  exit 2
}
trap 'rm -rf "$TMP"' EXIT

python3 - "$WF" "$TMP" <<'PY' || exit 2
import pathlib, sys

path, outdir = sys.argv[1], sys.argv[2]
src = pathlib.Path(path).read_text()
if 'pr_guard:' not in src:
    sys.exit(f'{path}: no pr_guard job found')
rest = src.split('pr_guard:', 1)[1]
if 'run: |' not in rest:
    sys.exit(f'{path}: pr_guard has no `run: |` block')
block = rest.split('run: |', 1)[1]

lines = []
for line in block.splitlines():
    indent = len(line) - len(line.lstrip())
    if line.strip() and indent < 10:
        break
    lines.append(line[10:] if len(line) > 10 else '')

if not any(l.strip() for l in lines):
    sys.exit(f'{path}: the pr_guard run block extracted empty')

pathlib.Path(outdir, 'pr_guard.sh').write_text('\n'.join(lines) + '\n')
PY

if [ -n "${BODY_FILE:-}" ]; then
  BODY="$(cat "$BODY_FILE")" || {
    echo "cannot read BODY_FILE=$BODY_FILE" >&2
    exit 2
  }
  SOURCE="BODY_FILE=$BODY_FILE"
else
  command -v gh >/dev/null 2>&1 || {
    echo "gh not installed; set BODY_FILE to check a body offline" >&2
    exit 2
  }
  NUMBER="${PR_NUMBER:-21}"
  BODY="$(gh pr view "$NUMBER" --json body -q .body 2>/dev/null)" || {
    echo "cannot read PR #$NUMBER from gh" >&2
    exit 2
  }
  SOURCE="PR #$NUMBER"
fi

if [ "${#BODY}" -lt 200 ]; then
  printf '\033[31m✘\033[0m %s body is %s chars — refusing to report a pass on a body that is not there\n' \
    "$SOURCE" "${#BODY}" >&2
  exit 2
fi

OUTPUT="$(printf '%s' "$BODY" | PR_BODY="$(cat)" bash "$TMP/pr_guard.sh" 2>&1)"
WARNINGS="$(printf '%s\n' "$OUTPUT" | grep -c '::warning::' || true)"

# --- L-0001: every SHA in the body must resolve in this repository ------------
# The guard above reads the prose; it cannot tell a real commit hash from an
# invented one. A body citing a commit that does not exist passed every check we
# had for two review rounds. Short all-digit tokens are skipped: they are almost
# always fragments of the UUIDs in the examples, not commit hashes.
REF="${BODY_REF:-HEAD}"
MISSING_HASHES=0
HASH_NOTES=""
if git rev-parse --git-dir >/dev/null 2>&1; then
  # A token must not be part of a longer word: `arena/a25f5404-partspeddle` is a
  # branch name, not a commit, and the boundaries on `/` and `-` exclude it.
  TOKENS="$(printf '%s' "$BODY" | python3 -c '
import re, sys
text = sys.stdin.read()
for token in sorted(set(re.findall(r"(?<![A-Za-z0-9/_-])[0-9a-f]{7,40}(?![A-Za-z0-9/_-])", text))):
    if re.search(r"[a-f]", token):
        print(token)
')"
  while IFS= read -r token; do
    [ -n "$token" ] || continue
    if ! git cat-file -e "${token}^{commit}" 2>/dev/null; then
      MISSING_HASHES=$((MISSING_HASHES + 1))
      HASH_NOTES="${HASH_NOTES}      ${token} does not resolve to a commit here"$'\n'
    elif [ -n "${BODY_REF:-}" ] && ! git merge-base --is-ancestor "$token" "$REF" 2>/dev/null; then
      # Only reported when a ref was named explicitly; otherwise "not reachable
      # from HEAD" is noise, since a body may legitimately cite another branch.
      HASH_NOTES="${HASH_NOTES}      note: ${token} exists but is not reachable from ${REF}"$'\n'
    fi
  done <<< "$TOKENS"
fi

printf '  source: %s (%s chars)\n' "$SOURCE" "${#BODY}"
if [ "${WARNINGS:-0}" -eq 0 ] && [ "$MISSING_HASHES" -eq 0 ]; then
  printf '  \033[32m✔ PASS\033[0m guard emits 0 warnings; every cited SHA resolves\n'
  [ -z "$HASH_NOTES" ] || printf '%s' "$HASH_NOTES"
  exit 0
fi

if [ "${WARNINGS:-0}" -gt 0 ]; then
  printf '  \033[31m✘ FAIL\033[0m guard emits %s warning(s):\n' "$WARNINGS"
  printf '%s\n' "$OUTPUT" | grep '::warning::' | sed 's/^/      /'
fi
if [ "$MISSING_HASHES" -gt 0 ]; then
  printf '  \033[31m✘ FAIL\033[0m %s cited SHA(s) do not resolve in this repository:\n' "$MISSING_HASHES"
fi
[ -z "$HASH_NOTES" ] || printf '%s' "$HASH_NOTES"
exit 1
