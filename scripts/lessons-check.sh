#!/usr/bin/env bash
#
# lessons-check.sh — fail when docs/LESSONS.md breaks its own format.
#
#   ./scripts/lessons-check.sh
#
# Why this exists: a lessons file that is not checked becomes a diary. The rules
# are the ones the file states about itself — every entry has the six fields, the
# Unmechanized list matches the entries that really have no guard, every quoted
# guard path exists, and the index matches the entries. A lesson that names a
# guard which was later deleted is worse than no lesson: it says the mistake is
# handled when nothing handles it.
#
# Exit codes: 0 = clean, 1 = violations, 2 = cannot check (no file, no python3).
# 2 is never a pass.
set -uo pipefail

ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || {
  echo "not inside a git repository" >&2
  exit 2
}
cd "$ROOT"

FILE="${LESSONS_FILE:-docs/LESSONS.md}"
[ -f "$FILE" ] || {
  echo "missing $FILE" >&2
  exit 2
}

command -v python3 >/dev/null 2>&1 || {
  echo "python3 not available" >&2
  exit 2
}

python3 - "$FILE" <<'PY'
import os
import re
import sys

path = sys.argv[1]
text = open(path, encoding="utf-8").read()
lines = text.splitlines()

ENTRY = re.compile(r"^### (L-\d{4}) — (.+)$")
FIELD = ["**When.**", "**Scenario.**", "**Mechanism.**", "**Rule.**", "**Enforcement.**", "**Recurrence.**"]

# Split into entry blocks: an entry runs until the next `### ` or `## ` heading.
starts = [i for i, line in enumerate(lines) if ENTRY.match(line)]
entries = []
for n, start in enumerate(starts):
    end = starts[n + 1] if n + 1 < len(starts) else len(lines)
    for i in range(start + 1, end):
        if lines[i].startswith("## "):
            end = i
            break
    entries.append((ENTRY.match(lines[start]).group(1), "\n".join(lines[start:end])))

problems = []
seen = set()
guarded = []
attention = []

for ident, block in entries:
    if ident in seen:
        problems.append(f"{ident}: duplicate id")
    seen.add(ident)

    for field in FIELD:
        if field not in block:
            problems.append(f"{ident}: missing {field}")

    enforcement = ""
    for line in block.splitlines():
        if FIELD[4] in line:
            enforcement = line
            break

    has_guard = "`guard:`" in enforcement
    has_attention = "`attention:`" in enforcement
    if not has_guard and not has_attention:
        problems.append(f"{ident}: enforcement names neither `guard:` nor `attention:`")
    if has_guard and has_attention:
        problems.append(f"{ident}: enforcement claims both a guard and attention only")

    if has_guard:
        # Every backticked token after `guard:` that looks like a path must exist.
        tail = enforcement.split("`guard:`", 1)[1]
        found = False
        for token in re.findall(r"`([^`]+)`", tail):
            if "/" in token or token.endswith((".sh", ".ts", ".json", ".yml", ".yaml", ".mjs")):
                found = True
                if not os.path.exists(token):
                    problems.append(f"{ident}: guard path does not exist: {token}")
        if not found:
            problems.append(f"{ident}: `guard:` names no path in backticks")
        guarded.append(ident)
    elif has_attention:
        attention.append(ident)

# The Unmechanized list must be exactly the attention-only entries.
unmechanized = []
in_section = False
for line in lines:
    if line.startswith("## Unmechanized"):
        in_section = True
        continue
    if in_section and line.startswith("## "):
        break
    if in_section:
        unmechanized.extend(re.findall(r"`(L-\d{4})`", line))

# The heading's own tally must match the list beneath it: `(5)` over two entries
# reads as five and is checked by nobody.
TALLY = None
for line in lines:
    m = re.match(r"^## Unmechanized \((\d+)\)", line)
    if m:
        TALLY = int(m.group(1))
        break
if TALLY is None:
    problems.append("Unmechanized: heading is missing its `(n)` tally")
elif TALLY != len(unmechanized):
    problems.append(f"Unmechanized: heading says ({TALLY}) but the list has {len(unmechanized)}")

if len(unmechanized) != len(set(unmechanized)):
    problems.append("Unmechanized: duplicate id")
if set(unmechanized) != set(attention):
    missing = sorted(set(attention) - set(unmechanized))
    stale = sorted(set(unmechanized) - set(attention))
    if missing:
        problems.append("Unmechanized: missing attention-only entries " + ", ".join(missing))
    if stale:
        problems.append("Unmechanized: lists " + ", ".join(stale) + " which has a guard")

# An entry whose heading does not parse is invisible to every check below it:
# change the em dash and the entry silently stops being validated. Count the
# `### ` headings in the file and require every one of them to have parsed.
heading_ids = [line for line in lines if line.startswith("### ")]
unparsed = [line for line in heading_ids if not ENTRY.match(line)]
if unparsed:
    for line in unparsed:
        problems.append(f"heading does not parse as an entry: {line[:60]}")

# The index table must match the entries.
index_ids = {m for line in lines if line.startswith("| L-") for m in re.findall(r"\| (L-\d{4}) ", line + " ")}
if index_ids != seen:
    missing = sorted(seen - index_ids)
    extra = sorted(index_ids - seen)
    if missing:
        problems.append("index: missing " + ", ".join(missing))
    if extra:
        problems.append("index: lists unknown " + ", ".join(extra))

print(f"lessons-check: {path}")
print(f"  {len(entries)} entries · {len(guarded)} guarded · {len(attention)} attention-only")
for problem in problems:
    print(f"  FAIL  {problem}")

if problems:
    print(f"lessons-check: {len(problems)} violation(s)")
    sys.exit(1)

print("lessons-check: clean")
sys.exit(0)
PY
