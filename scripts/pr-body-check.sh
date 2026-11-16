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

printf '  source: %s (%s chars)\n' "$SOURCE" "${#BODY}"
if [ "${WARNINGS:-0}" -eq 0 ]; then
  printf '  \033[32m✔ PASS\033[0m guard emits 0 warnings\n'
  exit 0
fi

printf '  \033[31m✘ FAIL\033[0m guard emits %s warning(s):\n' "$WARNINGS"
printf '%s\n' "$OUTPUT" | grep '::warning::' | sed 's/^/      /'
exit 1
