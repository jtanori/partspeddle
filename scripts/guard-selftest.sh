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

# The real PR #17 body, not a synthetic string. This is the case that defeated
# the first version of the contradiction check: "closes **#2 only**" carried
# markdown emphasis, and the no-close decision had no literal marker line.
run_block 1 "$(python3 -c 'import base64, sys; sys.stdout.buffer.write(base64.b64decode(open(sys.argv[1], "rb").read()))' scripts/fixtures/pr17-body.b64)" "$TMP/pr17.out"
check "real PR #17 contradiction is caught" "$TMP/pr17.out" yes "both closes issues and says it does not"

# G9: the previous has_close regex used [^\n] (which in a POSIX bracket means
# "neither backslash nor the letter n") and matched prose like "fixes; #20".
printf 'This does not close any issue. No silent unrelated fixes; #20 is unchanged.\n' >"$TMP/prose.md"
run_block 1 "$(cat "$TMP/prose.md")" "$TMP/pr-prose.out"
check "prose containing 'fixes' is not a closing keyword" "$TMP/pr-prose.out" no "both closes issues and says it does not"

# The unfilled template must not look like a decision. Its HTML placeholder used
# to contain the literal 'does-not-close', which made the check vacuous.
run_block 1 "$(cat .github/pull_request_template.md)" "$TMP/tmpl.out"
check "unfilled template does not read as a no-close decision" "$TMP/tmpl.out" no "both closes issues and says it does not"
check "unfilled template is flagged as undecided" "$TMP/tmpl.out" yes "declares neither a closing keyword"

# G10: evidence quotes closing syntax. A fenced block is a quotation, not a
# declaration, and GitHub does not close on a reference inside a code block.
cat >"$TMP/fenced.md" <<'FENCED'
This does not close any issue.

```text
Closes #7, #14, #20
```
FENCED
run_block 1 "$(cat "$TMP/fenced.md")" "$TMP/pr-fenced.out"
check "closing syntax inside a fenced block is not a declaration" "$TMP/pr-fenced.out" no "both closes issues"

# B3: the unfilled template must not satisfy provenance or the negative control
# from its own legend, label column, and placeholder example.
check "unfilled template is flagged as having no evidence" "$TMP/tmpl.out" yes "row 1 carries no evidence"
check "unfilled template is flagged as having no negative control" "$TMP/tmpl.out" yes "No negative control shown"

cat >"$TMP/no-prov.md" <<'NOPROV'
## 🧾 Evidence Provenance

No table here.
NOPROV
run_block 1 "$(cat "$TMP/no-prov.md")" "$TMP/pr-noprov.out"
check "missing provenance table is caught" "$TMP/pr-noprov.out" yes "no provenance table rows found"

cat >"$TMP/good.md" <<'MD'
## 🔗 Issue
Closes #42
**Closing decision:** closes #42, DoD evidenced below
## 📐 Independent Plan vs Issue Plan
## 🧾 Evidence Provenance
| # | Claim | Label | Evidence |
| --- | --- | --- | --- |
| 1 | suite passes | EXECUTED | pnpm test -> 17/17 |
| 2 | mechanism | DERIVED | read src/services/auth-service.ts |
| 3 | docker | NOT RUN | no docker in this sandbox |
revert -> 1 failed, 11 passed; restore -> 12 passed
## ✅ Definition of Done
## 🧪 Test Evidence
## 🖥 Manual Verification
## 🚫 Anti-Scope Compliance
MD
run_block 1 "$(cat "$TMP/good.md")" "$TMP/pr-good.out"
check "compliant PR emits zero warnings" "$TMP/pr-good.out" no "::warning::"

# A row that names a label but supplies no evidence. Deleting a row is legal
# under per-row checking; an absent table is caught by the fixture above.
sed 's/| 3 | docker | NOT RUN | no docker in this sandbox |/| 3 | docker | NOT RUN |  |/' \
  "$TMP/good.md" >"$TMP/no-provenance.md"
run_block 1 "$(cat "$TMP/no-provenance.md")" "$TMP/pr-prov.out"
check "provenance row without evidence is caught" "$TMP/pr-prov.out" yes "row 3 carries no evidence"

# A PR that references several issues but closes none must NOT trigger the
# per-issue evidence warning: that branch is unreachable by design.
printf 'References #7 and #14 and #20.\n\nThis does not close any of them.\n' >"$TMP/multi-ref.md"
run_block 1 "$(cat "$TMP/multi-ref.md")" "$TMP/pr-multi.out"
check "multi-reference without closing does not demand per-issue evidence" "$TMP/pr-multi.out" no "per-issue evidence"

printf 'Closes #7 and Closes #14\n' >"$TMP/multi-close.md"
run_block 1 "$(cat "$TMP/multi-close.md")" "$TMP/pr-multi2.out"
check "multi-issue close does demand per-issue evidence" "$TMP/pr-multi2.out" yes "per-issue evidence"

# The canonical form: one keyword, a comma-separated list. The repeated-keyword
# fixture above passed while this one was silently counting a single issue.
printf 'Closes #7, #14, #20\n' >"$TMP/multi-list.md"
run_block 1 "$(cat "$TMP/multi-list.md")" "$TMP/pr-list.out"
check "comma-separated close list demands per-issue evidence" "$TMP/pr-list.out" yes "per-issue evidence"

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
