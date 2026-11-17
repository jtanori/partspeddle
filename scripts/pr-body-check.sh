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

# --- L-0001: every cited SHA must belong to the branch under review ----------
# The guard above reads the prose; it cannot tell a real commit hash from an
# invented one. A body citing a commit that does not exist passed every check we
# had for two review rounds.
#
# Two corrections from review (PR #33, round 1):
#   - "exists in my object store" is not "exists on this branch". A single-branch
#     clone of the reviewed branch cannot see a commit that lives elsewhere, so
#     the question asked here is ancestry against the reviewed ref, not presence.
#   - A fenced block is a quotation, not a declaration - the rule the guard above
#     already applies. Hashes inside fences are not checked.
#
# L-0001's own exception is honoured: a line that names where the commit lives
# (a branch, a remote ref, a clone) may cite a commit from elsewhere.
# BODY_REF overrides the reviewed ref (default: the checked-out branch head).
REF="${BODY_REF:-$(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo HEAD)}"
HASH_FAILS=0
HASH_NOTES=""
if git rev-parse --git-dir >/dev/null 2>&1; then
  printf '%s' "$BODY" > "$TMP/body.md"
  HASH_OUT="$(python3 - "$TMP/body.md" "$REF" <<'HASHPY'
import re
import subprocess
import sys

body = open(sys.argv[1], encoding="utf-8").read()
ref = sys.argv[2]

kept, fenced = [], False
for line in body.splitlines():
    if line.lstrip().startswith("```"):
        fenced = not fenced
        continue
    if not fenced:
        kept.append(line)

TOKEN = re.compile(r"(?<![A-Za-z0-9/_-])[0-9a-f]{7,40}(?![A-Za-z0-9/_-])")
NAMES_REF = re.compile(r"\b(branch|clones?|refs?)\b|\b(origin|arena|fix|docs|feat|chore)/", re.I)


def commit_exists(sha):
    return subprocess.run(["git", "cat-file", "-e", sha + "^{commit}"], capture_output=True).returncode == 0


def is_ancestor(sha):
    return subprocess.run(["git", "merge-base", "--is-ancestor", sha, ref], capture_output=True).returncode == 0


failures = 0
for line in kept:
    for token in TOKEN.findall(line):
        if not re.search(r"[a-f]", token):
            continue
        if is_ancestor(token):
            continue
        if NAMES_REF.search(line):
            print("note: " + token + " is cited as living elsewhere, which that line says")
            continue
        failures += 1
        if commit_exists(token):
            print("FAIL " + token + " exists but is not on " + ref + " - name the branch that carries it")
        else:
            print("FAIL " + token + " is not a commit on " + ref)
print("SUMMARY " + str(failures))
HASHPY
)"
  HASH_NOTES="$(printf '%s\n' "$HASH_OUT" | grep -v '^SUMMARY ' | sed '/^$/d')"
  HASH_FAILS="$(printf '%s\n' "$HASH_OUT" | sed -n 's/^SUMMARY //p')"
  : "${HASH_FAILS:=0}"
fi

printf '  source: %s (%s chars, ref %s)\n' "$SOURCE" "${#BODY}" "$REF"
if [ "${WARNINGS:-0}" -eq 0 ] && [ "${HASH_FAILS:-0}" -eq 0 ]; then
  printf '  \033[32m✔ PASS\033[0m guard emits 0 warnings; every cited SHA is on %s\n' "$REF"
  [ -z "$HASH_NOTES" ] || printf '%s\n' "$HASH_NOTES" | sed 's/^/      /'
  exit 0
fi

if [ "${WARNINGS:-0}" -gt 0 ]; then
  printf '  \033[31m✘ FAIL\033[0m guard emits %s warning(s):\n' "$WARNINGS"
  printf '%s\n' "$OUTPUT" | grep '::warning::' | sed 's/^/      /'
fi
if [ "${HASH_FAILS:-0}" -gt 0 ]; then
  printf '  \033[31m✘ FAIL\033[0m %s cited SHA(s) are not on %s:\n' "$HASH_FAILS" "$REF"
  printf '%s\n' "$HASH_NOTES" | grep '^FAIL ' | sed 's/^FAIL /      /'
fi
exit 1
