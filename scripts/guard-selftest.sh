#!/usr/bin/env bash
#
# guard-selftest.sh — prove the Workflow Guard's checks can actually fire.
#
# A guard that cannot fail is decoration. This extracts the real `run:` blocks
# from .github/workflows/workflow-guard.yml (not a copy — a copy would drift) and
# executes them against bodies that should and should not trigger warnings.
#
#   ./scripts/guard-selftest.sh
#
set -uo pipefail

ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"
WF=".github/workflows/workflow-guard.yml"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# Split the workflow into its runnable blocks, preserving order:
#   block 1 = pr_guard, block 2 = issue_guard
python3 - "$WF" "$TMP" <<'PY'
import sys, pathlib
src = pathlib.Path(sys.argv[1]).read_text().splitlines()
out, blocks, current = sys.argv[2], [], None
for line in src:
    if line.strip() == 'run: |':
        current = []
        continue
    if current is not None:
        if line.strip() and (len(line) - len(line.lstrip())) < 10:
            blocks.append(current); current = None
        else:
            current.append(line[10:] if len(line) > 10 else '')
if current is not None:
    blocks.append(current)
for i, block in enumerate(blocks, start=1):
    pathlib.Path(f'{out}/block{i}.sh').write_text('\n'.join(block) + '\n')
print(f'extracted {len(blocks)} run block(s)')
PY

pass=0; fail=0
check() { # <description> <output-file> <expect: yes|no> <pattern>
  local desc="$1" file="$2" want="$3" pattern="$4" hit=no
  grep -qF -- "$pattern" "$file" && hit=yes
  if [ "$hit" = "$want" ]; then
    printf '  \033[32m✔ PASS\033[0m %s\n' "$desc"; pass=$((pass+1))
  else
    printf '  \033[31m✘ FAIL\033[0m %s (expected %s to be %s)\n' "$desc" "$pattern" "$want"
    fail=$((fail+1))
  fi
}

run_block() { # <block> <body> <output-file>
  PR_BODY="$2" ISSUE_BODY="$2" bash "$TMP/block$1.sh" >"$3" 2>&1
}

echo "▸ pr_guard"

cat >"$TMP/good.md" <<'MD'
## 🔗 Issue
Closes #42
## 🧾 Evidence Provenance
| claim | label |
| a | EXECUTED |
| b | DERIVED |
| c | NOT RUN |
negative control: revert -> fails
## ✅ Definition of Done
## 🧪 Test Evidence
## 🖥 Manual Verification
## 🚫 Anti-Scope Compliance
MD
run_block 1 "$(cat "$TMP/good.md")" "$TMP/pr-good.out"
check "compliant PR emits no missing-provenance warning" "$TMP/pr-good.out" no "no 'EXECUTED' label found"
check "compliant PR emits no closing warning" "$TMP/pr-good.out" no "declares neither a closing keyword"

# Negative control 1: strip a provenance label.
grep -v 'NOT RUN' "$TMP/good.md" >"$TMP/no-provenance.md"
run_block 1 "$(cat "$TMP/no-provenance.md")" "$TMP/pr-prov.out"
check "missing NOT RUN label is caught" "$TMP/pr-prov.out" yes "no 'NOT RUN' label found"

# Negative control 2: no closing keyword and no decision.
printf '## ✅ Definition of Done\n' >"$TMP/bare.md"
run_block 1 "$(cat "$TMP/bare.md")" "$TMP/pr-bare.out"
check "undefined closing decision is caught" "$TMP/pr-bare.out" yes "declares neither a closing keyword"

# Negative control 3: contradiction — closes and says it does not.
printf 'Closes #7\n\n**Closing decision:** does-not-close\n' >"$TMP/both.md"
run_block 1 "$(cat "$TMP/both.md")" "$TMP/pr-both.out"
check "contradictory closing decision is caught" "$TMP/pr-both.out" yes "both closes issues and says it does not"

echo "▸ issue_guard"

cat >"$TMP/issue-good.md" <<'MD'
**Issue type:** feature
**Falsifiability** — this would be proven wrong by ...
<!-- verify
branch = main
suite = echo hi
-->
🎯 Goals
✨ Feature List
🚧 Constraints
🔗 Prerequisites
🔍 Evidence
🗺 Planned Changes
✅ Definition of Done
🧪 Testing Requirements
🚫 What NOT to Do
⏪ Rollback Plan
MD
run_block 2 "$(cat "$TMP/issue-good.md")" "$TMP/issue-good.out"
check "compliant issue emits no verify-block warning" "$TMP/issue-good.out" no "no '<!-- verify"

printf '## something\n' >"$TMP/issue-bare.md"
run_block 2 "$(cat "$TMP/issue-bare.md")" "$TMP/issue-bare.out"
check "missing verify block is caught" "$TMP/issue-bare.out" yes "no '<!-- verify"
check "missing issue type is caught" "$TMP/issue-bare.out" yes "no declared type"

printf '\n  PASS %d   FAIL %d\n' "$pass" "$fail"
[ "$fail" -eq 0 ] || exit 1
