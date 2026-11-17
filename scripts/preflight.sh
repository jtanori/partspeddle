#!/usr/bin/env bash
#
# preflight.sh — run every gate #18 defines, print one table, exit on the verdict.
#
#   ./scripts/preflight.sh              # full battery
#   ./scripts/preflight.sh --fast       # skip the BDD suite (the slowest check)
#   ./scripts/preflight.sh --no-issue   # skip the end-to-end issue run
#   ./scripts/preflight.sh --full-verify  # run the issue's gates too, for a real
#                                         # attestation (slower; needs a working
#                                         # build/lint/typecheck toolchain)
#
# Exit codes: 0 = every check passed, or failed only in a way this ticket already
# accepted; 1 = an unexpected failure; 2 = cannot run (no deps, not a repo).
#
# The known-and-accepted failure is the login timing assertion owned by #20. It is
# reported as KNOWN, never as PASS: the whole point of #18 is that a gate which
# cannot be shown failing is not evidence, so this script must not launder one.
#
# Written for the bash 3.2 that ships with macOS: no mapfile, no readarray, no
# associative arrays, no ${x,,}. The portability check below enforces that on
# every tracked script, including this one.
set -uo pipefail

cd "$(git rev-parse --show-toplevel 2>/dev/null)" 2>/dev/null || {
  echo "preflight: not inside a git repository" >&2
  exit 2
}

FAST=0
RUN_ISSUE=1
FULL_VERIFY=0
for arg in "$@"; do
  case "$arg" in
    --fast) FAST=1 ;;
    --no-issue) RUN_ISSUE=0 ;;
    --full-verify) FULL_VERIFY=1 ;;
    -h|--help) sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "preflight: unknown flag $arg (try --help)" >&2; exit 2 ;;
  esac
done

PASS_N=0
FAIL_N=0
KNOWN_N=0
SKIP_N=0
ROWS=""

row() { # status, name, detail
  ROWS="${ROWS}$(printf '  %-7s %-26s %s' "$1" "$2" "$3")"$'\n'
  case "$1" in
    PASS) PASS_N=$((PASS_N + 1)) ;;
    FAIL) FAIL_N=$((FAIL_N + 1)) ;;
    KNOWN) KNOWN_N=$((KNOWN_N + 1)) ;;
    SKIP) SKIP_N=$((SKIP_N + 1)) ;;
  esac
}

have() { command -v "$1" >/dev/null 2>&1; }

# Collect a command's output and exit code without letting `set -e` semantics eat it.
capture() { OUT="$("$@" 2>&1)"; RC=$?; }

# ANSI off, then the first line that looks like a cause rather than a summary.
# A FAIL row that says only "exit 127" makes the reader guess; that is the
# habit this ticket exists to break, so every failure carries its own words.
strip_ansi() { printf '%s\n' "$1" | sed $'s/\033\\[[0-9;]*m//g'; }
first_err() {
  strip_ansi "$1" | grep -viE '^\s*$|^\s*Checking formatting|^\s*[✔✘]? *$' \
    | grep -E 'not found|No such file|Permission denied|command not found|error|Error|Error:|✘|FAIL|warn' \
    | head -1 | sed 's/^ *//' | cut -c1-88
}

echo "preflight: $(git rev-parse --short HEAD) on $(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo detached)"
echo "preflight: $(uname -s) $(uname -r), bash ${BASH_VERSION}"
echo

# 1 — dependencies. Every later check needs node_modules; say so once.
if [ ! -d node_modules ]; then
  echo "preflight: node_modules missing — run 'pnpm install --frozen-lockfile' first" >&2
  exit 2
fi

# 1b — the files these checks execute. A missing one is a workspace problem, not
#      a gate failure, and it must not surface as "exit 127 — No such file".
REQUIRED="scripts/guard-selftest.sh scripts/verify-issue-selftest.sh scripts/pr-body-check.sh scripts/verify-issue.sh services/auth-service/tests/bdd/features docs/workflow/features"
MISSING_FILES=""
for f in $REQUIRED; do
  [ -e "$f" ] || MISSING_FILES="${MISSING_FILES}${f} "
done
if [ -n "$MISSING_FILES" ]; then
  row FAIL "workspace files" "missing: $(printf '%s' "$MISSING_FILES" | cut -c1-60)"
else
  row PASS "workspace files" "all 6 present"
fi

# 2 — formatting.
if [ -x node_modules/.bin/prettier ]; then
  capture ./node_modules/.bin/prettier --check '**/*.{ts,tsx,js,jsx,json,md,yml,yaml}'
  if [ "$RC" -eq 0 ]; then row PASS "prettier" "clean"; else row FAIL "prettier" "$(first_err "$OUT")"; fi
else
  row SKIP "prettier" "binary not installed"
fi

# 3 — the workflow guard's own selftest, including its negative controls.
if [ ! -x scripts/guard-selftest.sh ]; then row SKIP "guard-selftest" "not in this tree"
else
capture ./scripts/guard-selftest.sh
GUARD_TALLY="$(printf '%s\n' "$OUT" | grep -E '^ *PASS [0-9]+ +FAIL [0-9]+' | tail -1 | sed 's/^ *//')"
if [ "$RC" -eq 0 ]; then row PASS "guard-selftest" "${GUARD_TALLY:-exit 0}"
else row FAIL "guard-selftest" "${GUARD_TALLY:-exit $RC — $(first_err "$OUT")}"; fi
fi

# 3b — the pre-commit hook must refuse a stale base and allow a deliberate
#      deletion. A hook that never blocks is decoration; one that blocks routine
#      work gets --no-verify, so both halves are tested (L-0005).
if [ ! -x scripts/pre-commit-selftest.sh ]; then row SKIP "pre-commit-selftest" "not in this tree"
else
capture ./scripts/pre-commit-selftest.sh
PCH_TALLY="$(printf '%s\n' "$OUT" | grep -E '^PASS [0-9]+ +FAIL [0-9]+' | tail -1)"
if [ "$RC" -eq 0 ]; then row PASS "pre-commit-selftest" "${PCH_TALLY:-exit 0}"
else row FAIL "pre-commit-selftest" "${PCH_TALLY:-exit $RC — $(first_err "$OUT")}"; fi
fi

# 4 — the verifier's own selftest, including injection and consent cases.
if [ ! -x scripts/verify-issue-selftest.sh ]; then row SKIP "verify-issue-selftest" "not in this tree"
else
capture ./scripts/verify-issue-selftest.sh
VJ_TALLY="$(printf '%s\n' "$OUT" | grep -E '^ *PASS [0-9]+ +FAIL [0-9]+' | tail -1 | sed 's/^ *//')"
if [ "$RC" -eq 0 ]; then row PASS "verify-issue-selftest" "${VJ_TALLY:-exit 0}"
else row FAIL "verify-issue-selftest" "${VJ_TALLY:-exit $RC — $(first_err "$OUT")}"; fi
fi

# 5 — the body that is actually under review, replayed against the guard it is
#     judged by. This used to check docs/pr-body-21.md unconditionally, which
#     meant a PR's own body was never checked by the gate battery (review, PR #33).
#     The body is the live PR for this branch when gh can resolve one; otherwise
#     BODY_FILE, and otherwise the row says it cannot check rather than passing.
if [ -x scripts/pr-body-check.sh ]; then
  BODY_TMP="$(mktemp)"; trap 'rm -f "$BODY_TMP"' EXIT
  LABEL=""
  if [ -n "${BODY_FILE:-}" ] && [ -f "${BODY_FILE}" ]; then
    BODY_FILE="$BODY_FILE" capture ./scripts/pr-body-check.sh
    LABEL="${BODY_FILE} (BODY_FILE)"
  elif command -v gh >/dev/null 2>&1 && gh pr view --json body -q .body > "$BODY_TMP" 2>/dev/null && [ -s "$BODY_TMP" ]; then
    BODY_FILE="$BODY_TMP" capture ./scripts/pr-body-check.sh
    LABEL="live PR body for $(git rev-parse --abbrev-ref HEAD 2>/dev/null)"
  else
    RC=2
  fi

  if [ -z "$LABEL" ]; then
    row SKIP "pr-body-check" "no PR resolves for this branch and no BODY_FILE"
  elif [ "$RC" -eq 0 ]; then
    row PASS "pr-body-check" "0 warnings, every SHA on the ref ($LABEL)"
  elif [ "$RC" -eq 2 ]; then
    row SKIP "pr-body-check" "cannot read a body ($LABEL)"
  else
    WARNS="$(printf '%s\n' "$OUT" | grep -c '::warning::')"
    HASHES="$(printf '%s\n' "$OUT" | sed -n 's/.*\([0-9][0-9]*\) cited SHA(s).*/\1/p' | head -1)"
    row FAIL "pr-body-check" "${WARNS} warning(s), ${HASHES:-0} hash failure(s) in $LABEL"
  fi
else
  row SKIP "pr-body-check" "script not present on this branch"
fi

# 6 — the lessons file enforces its own format (docs/LESSONS.md, L-0001..): every
#     entry has its fields, every quoted guard path exists, and the Unmechanized
#     list matches the entries that really have no guard. The count of
#     attention-only lessons is printed so the debt is visible, not forgotten.
if [ -x scripts/lessons-check.sh ]; then
  capture ./scripts/lessons-check.sh
  LESSONS_TALLY="$(printf '%s\n' "$OUT" | grep -E '^  [0-9]+ entries' | sed 's/^ *//')"
  if [ "$RC" -eq 0 ]; then
    row PASS "lessons-check" "${LESSONS_TALLY:-clean}"
  else
    row FAIL "lessons-check" "$(first_err "$OUT")"
  fi
else
  row SKIP "lessons-check" "script not present on this branch"
fi

# 7 — bash 3.2 portability. Two rows, because they answer different questions:
#     the scan asks whether a bash-4 construct is used at all; the parse row
#     asks whether this machine's /bin/bash accepts the scripts, and can only
#     answer on a machine whose /bin/bash is 3.2.
BASH4_HITS=""
SH_COUNT="$(git ls-files '*.sh' | wc -l | tr -d ' ')"
for f in $(git ls-files '*.sh'); do
  # Anchored on the call form — the construct name followed by whitespace — so
  # that prose about a construct, and this pattern itself, do not count as one.
  # The last alternative is a class the bash-4 scan missed: a heredoc opened
  # inside a command substitution parses in bash 5 and not in 3.2 (macOS
  # /bin/bash), which is how PR #33 shipped a script that would not start there.
  hit="$(grep -nE 'mapfile[[:space:]]|readarray[[:space:]]|declare[[:space:]]+-A|local[[:space:]]+-n|\[\[[[:space:]]+-v[[:space:]]|\$\{[A-Za-z_]+,,|\$\{[A-Za-z_]+\^\^|\$\([^)]*<<' "$f" 2>/dev/null \
    | grep -vE '^[0-9]+: *#')"
  [ -n "$hit" ] && BASH4_HITS="${BASH4_HITS}${f}:${hit} " 
done
if [ -n "$BASH4_HITS" ]; then
  row FAIL "bash-3.2 constructs" "$(printf '%s' "$BASH4_HITS" | cut -c1-96)"
else
  row PASS "bash-3.2 constructs" "none in $SH_COUNT scripts"
fi

if [ -f /bin/bash ] && /bin/bash -c '[ "${BASH_VERSINFO[0]}" -lt 4 ]' 2>/dev/null; then
  PARSE_BAD=""
  for f in $(git ls-files '*.sh'); do
    /bin/bash -n "$f" 2>/dev/null || PARSE_BAD="${PARSE_BAD}${f} "
  done
  if [ -n "$PARSE_BAD" ]; then
    row FAIL "bash-3.2 parse" "will not parse: $PARSE_BAD"
  else
    row PASS "bash-3.2 parse" "$(/bin/bash --version | head -1 | sed 's/.*version //;s/ .*//'), $SH_COUNT scripts"
  fi
fi

# 7 — BDD: the one suite #20 owns a failing step in.
if [ "$FAST" -eq 1 ]; then
  row SKIP "test:bdd" "--fast"
else
  capture pnpm exec turbo run test:bdd --force
  SCEN="$(printf '%s\n' "$OUT" | grep -E '[0-9]+ scenarios \((1 failed|[0-9]+ passed)' | tail -1 | sed 's/.*: *//')"
  BDD_PARSED="$(printf '%s\n' "$SCEN" | grep -oE '^[0-9]+' | head -1)"
  if [ "$RC" -eq 0 ]; then
    row PASS "test:bdd" "${SCEN:-exit 0}"
  elif printf '%s' "$OUT" | grep -qE '>= 100ms|timing equalisation'; then
    row KNOWN "test:bdd" "${SCEN:-1 failed}, timing step -> #20"
  else
    row FAIL "test:bdd" "${SCEN:-exit $RC}"
  fi
fi

# 7b — the feature paths the runner declares, checked against what it parsed.
#     runBdd() fails only on zero scenarios, so a feature directory that stops
#     resolving silently drops whole files: 12 parsed where 18 were declared
#     still reports success. That is the same vacuity defect one level up, and
#     it is how a macOS run reported 12 scenarios where Linux reported 18.
AUTH_FEATURES="services/auth-service/tests/bdd/features"
WF_FEATURES="docs/workflow/features"
DECLARED=0
MISSING_PATHS=""
for d in "$AUTH_FEATURES" "$WF_FEATURES"; do
  if [ ! -d "$d" ]; then
    MISSING_PATHS="${MISSING_PATHS}${d} "
    continue
  fi
  n=$(grep -hcE '^[[:space:]]*(Scenario|Scenario Outline):' "$d"/*.feature 2>/dev/null | awk '{t+=$1} END{print t+0}')
  DECLARED=$((DECLARED + n))
done
if [ -n "$MISSING_PATHS" ]; then
  row FAIL "bdd feature paths" "declared but absent: $MISSING_PATHS"
elif [ "$FAST" -eq 1 ]; then
  row SKIP "bdd feature paths" "$DECLARED scenarios declared, not compared (--fast)"
elif [ -z "${BDD_PARSED:-}" ]; then
  row SKIP "bdd feature paths" "$DECLARED declared; the suite reported no count"
elif [ "$BDD_PARSED" -ge "$DECLARED" ]; then
  row PASS "bdd feature paths" "$BDD_PARSED parsed, $DECLARED declared"
else
  row FAIL "bdd feature paths" "$BDD_PARSED parsed but $DECLARED declared — a path stopped resolving"
fi

# 8 — the issue's own verify block, executed end to end against this checkout.
#     The verifier refuses to run in states it cannot attest to (dirty tree,
#     unpushed HEAD, wrong branch, no consent). A refusal is not a failed gate,
#     and calling it one would be the same dishonesty this ticket removes — so
#     refusals are reported as SKIP with the verifier's own words.
REFUSAL='dirty|stash|unpushed|does not exist|cannot switch|diverged|not approved|approval|unsafe|not inside a git|no .suite = . line|git fetch failed|cannot read issue'
if [ "$RUN_ISSUE" -eq 0 ]; then
  row SKIP "verify-issue 18" "--no-issue"
elif [ ! -x scripts/verify-issue.sh ]; then
  row SKIP "verify-issue 18" "script not present on this branch"
else
  if [ "$FULL_VERIFY" -eq 1 ]; then
    capture ./scripts/verify-issue.sh 18 --trust-issue-suites
  else
    capture env SKIP_GATES=1 ./scripts/verify-issue.sh 18 --trust-issue-suites
  fi
  CLEAN_OUT="$(printf '%s\n' "$OUT" | sed $'s/\033\\[[0-9;]*m//g')"
  TALLY="$(printf '%s\n' "$CLEAN_OUT" | grep -E '^ *PASS [0-9]+ +FAIL [0-9]+ +SKIP [0-9]+' | tail -1 | sed 's/^ *//')"
  if [ -z "$TALLY" ]; then
    REASON="$(printf '%s\n' "$CLEAN_OUT" | grep '✘' | tail -1 | sed 's/.*✘ *//')"
    if printf '%s' "$REASON" | grep -qE "$REFUSAL"; then
      DIRTY_ALL="$(git status --porcelain 2>/dev/null | sed 's/^...//')"
      DIRTY="$(printf '%s' "$DIRTY_ALL" | head -3 | tr '\n' ' ')"
      if printf '%s' "$REASON" | grep -q 'dirty' && [ -n "$DIRTY" ]; then
        row SKIP "verify-issue 18" "refused: dirty — $(printf '%s' "$DIRTY" | cut -c1-64)"
      else
        row SKIP "verify-issue 18" "refused: $REASON"
      fi
    else
      row FAIL "verify-issue 18" "${REASON:-no summary and no refusal; exit $RC}"
    fi
  else
    # A non-zero exit is not a failure on its own: the verifier refuses to
    # report verification when it skipped gates or found an unpushed HEAD, and
    # that refusal is the point of the 55f1061 fix. Only FAIL > 0 is a failure.
    V_FAIL="$(printf '%s' "$TALLY" | awk '{print $4}')"
    if [ "$RC" -eq 0 ]; then
      row PASS "verify-issue 18" "$TALLY"
    elif [ "${V_FAIL:-0}" -eq 0 ]; then
      if [ "$FULL_VERIFY" -eq 1 ]; then
        row PASS "verify-issue 18" "$TALLY, suites green, not attested (see above)"
      else
        row PASS "verify-issue 18" "$TALLY, suites green; gates skipped so not an attestation"
      fi
    elif [ "$V_FAIL" -eq 1 ] && printf '%s' "$CLEAN_OUT" | grep -q 'test:bdd'; then
      row KNOWN "verify-issue 18" "$TALLY, only failure is #20"
    else
      row FAIL "verify-issue 18" "$TALLY"
    fi
  fi
fi

# 9 — CI is out of reach while the account is billing-blocked: state it, do not fake it.
row SKIP "CI" "not observable from here"

echo "  status  check                      detail"
echo "  ------  -------------------------  ------------------------------------------"
printf '%s' "$ROWS"
echo
printf '  %s passed, %s failed, %s known (#20), %s skipped\n' "$PASS_N" "$FAIL_N" "$KNOWN_N" "$SKIP_N"

if [ -n "$MISSING_FILES" ]; then
  UP="$(git rev-parse --abbrev-ref --symbolic-full-name '@{u}' 2>/dev/null || echo origin/HEAD)"
  echo
  echo "  hint: restore the missing paths from the branch that has them:"
  echo "    git checkout $UP -- $(printf '%s' "$MISSING_FILES")"
fi
if [ -n "${DIRTY_ALL:-}" ] && [ "$FAIL_N" -eq 0 ]; then
  echo
  echo "  hint: the issue run refuses on a dirty tree. Generated files belong in"
  echo "  .git/info/exclude, not in a commit:"
  printf '%s\n' "$DIRTY_ALL" | sed 's/^/    /'
fi

if [ "$FAIL_N" -gt 0 ]; then
  echo
  echo "  ✘ not review-ready: fix the FAIL rows above"
  exit 1
fi
if [ "$KNOWN_N" -gt 0 ]; then
  echo "  ✔ every gate that can pass does pass; the #20 timing step is left failing on purpose"
else
  echo "  ✔ all gates pass"
fi
exit 0
