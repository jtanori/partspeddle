#!/usr/bin/env bash
#
# verify-issue.sh — verify an issue's branch locally, using the issue itself as
# the source of truth for what "verified" means.
#
#   ./scripts/verify-issue.sh 18
#   ./scripts/verify-issue.sh 18 --suite 'pnpm --filter @partspeddle/auth-service test:bdd'
#   SKIP_GATES=1 ./scripts/verify-issue.sh 18      # diagnostic only; cannot verify
#   BODY_FILE=/tmp/issue.md ./scripts/verify-issue.sh 18   # offline / parser testing
#   ./scripts/verify-issue.sh 18 --trust-issue-suites  # explicit noninteractive trust
#
# Issue suites are UNTRUSTED commands, not a sandbox. Review the exact list and
# its sources before granting trust. Passing --trust-issue-suites is an explicit
# decision to run any executable and arguments the issue author specifies.
# Commands are whitespace-separated; shell syntax and quoting are not supported.
#
# The issue body carries a machine-readable block (see the README section at the
# bottom of this file). No comment, no extra file: the block travels with the
# issue, so it cannot go stale relative to the spec.
#
# Design rules, from Issue #18:
#   R1  every line of output is labelled PASS / FAIL / SKIP — nothing unlabelled
#   R3  the branch is verified by ancestry against the remote tip, not by name
#   R4  the script asserts it actually found a verify block; a missing block is a
#       failure, not a silent success
#
set -uo pipefail

ISSUE="${1:-}"
shift || true
EXTRA_SUITES=()
TRUST_ISSUE_SUITES=0
while [ $# -gt 0 ]; do
  case "$1" in
    --suite) [ $# -ge 2 ] || { echo "--suite requires an argument" >&2; exit 2; }; EXTRA_SUITES+=("$2"); shift 2 ;;
    --trust-issue-suites) TRUST_ISSUE_SUITES=1; shift ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

if [ -z "$ISSUE" ]; then
  sed -n '2,14p' "$0" | sed 's/^# \{0,1\}//'
  exit 2
fi

pass=0; fail=0; skip=0
ok()   { printf '  \033[32m✔ PASS\033[0m %s\n' "$*"; pass=$((pass+1)); }
no()   { printf '  \033[31m✘ FAIL\033[0m %s\n' "$*"; fail=$((fail+1)); }
meh()  { printf '  \033[33m– SKIP\033[0m %s\n' "$*"; skip=$((skip+1)); }
step() { printf '\n\033[1m▸ %s\033[0m\n' "$*"; }
die()  { printf '\n\033[31m✘ %s\033[0m\n' "$*" >&2; exit 1; }

ROOT="$(git rev-parse --show-toplevel 2>/dev/null)" || die "not inside a git repository"
cd "$ROOT"

# ── 1. Read the issue body ────────────────────────────────────────────────────
step "reading issue #$ISSUE"
if [ -n "${BODY_FILE:-}" ]; then
  BODY="$(cat "$BODY_FILE")"
  ok "body from BODY_FILE=$BODY_FILE"
else
  command -v gh >/dev/null || die "gh not installed and BODY_FILE unset"
  REPO="$(gh repo view --json nameWithOwner -q .nameWithOwner 2>/dev/null)" \
    || die "cannot determine repo (run inside a gh-authenticated checkout)"
  # REST, not `gh issue view`: the Projects-classic GraphQL deprecation breaks that.
  BODY="$(gh api "repos/$REPO/issues/$ISSUE" --jq .body 2>/dev/null)" \
    || die "cannot read issue #$ISSUE from $REPO"
  ok "body from $REPO#$ISSUE"
fi

# ── 2. Parse the verify block (R4: absence is a failure) ──────────────────────
step "parsing verify block"
BLOCK="$(printf '%s\n' "$BODY" | sed -n '/<!-- *verify/,/-->/p' | sed 's/<!-- *verify//; s/-->//')"
if [ -z "$BLOCK" ]; then
  no "no <!-- verify ... --> block in issue #$ISSUE"
  printf '\n  Add one (see the header of this script). Without it there is no\n'
  printf '  definition of done to verify against, so this run proves nothing.\n'
  exit 1
fi
ok "verify block found"

BRANCH="$(printf '%s\n' "$BLOCK" | sed -n 's/^branch *= *//p' | head -1)"
SUITES=()
# Not `mapfile`: that is a bash 4 builtin, and PR_REVIEW.md tells reviewers to
# run this script, so it has to work on the bash 3.2 that ships with macOS.
while IFS= read -r suite_line; do SUITES+=("$suite_line"); done \
  < <(printf '%s\n' "$BLOCK" | sed -n 's/^suite *= *//p')
if [ "${#EXTRA_SUITES[@]}" -gt 0 ]; then
  SUITES+=("${EXTRA_SUITES[@]}")
fi

[ -n "$BRANCH" ] || die "verify block has no 'branch =' line"
[ "${#SUITES[@]}" -gt 0 ] || die "verify block has no 'suite =' lines"
ok "target branch: $BRANCH"
ok "${#SUITES[@]} issue-defined suite(s)"

# ── 3. Branch: switch if needed, fast-forward if behind (R3) ──────────────────
step "branch"
[ -z "$(git status --porcelain)" ] || die "working tree is dirty — commit or stash first"

git fetch --quiet origin || die "git fetch failed"
REMOTE_TIP="$(git rev-parse "origin/$BRANCH" 2>/dev/null)" || die "origin/$BRANCH does not exist"

CURRENT="$(git rev-parse --abbrev-ref HEAD)"
if [ "$CURRENT" != "$BRANCH" ]; then
  if [ "${ALLOW_SWITCH:-0}" != "1" ]; then
    printf '  \033[33m– SKIP\033[0m on %s, issue wants %s. Re-run with ALLOW_SWITCH=1 to switch.\n' "$CURRENT" "$BRANCH"
    printf '\n\033[31m✘ not verified on the intended branch\033[0m\n'
    exit 1
  fi
  git switch --quiet "$BRANCH" 2>/dev/null \
    || git switch --quiet --track -c "$BRANCH" "origin/$BRANCH" \
    || die "cannot switch to $BRANCH"
  ok "switched from $CURRENT to $BRANCH"
else
  ok "already on $BRANCH"
fi

if git merge-base --is-ancestor "$REMOTE_TIP" HEAD; then
  ok "branch contains origin/$BRANCH tip ($(git rev-parse --short "$REMOTE_TIP"))"
else
  git merge --ff-only --quiet "origin/$BRANCH" \
    && ok "fast-forwarded to $(git rev-parse --short HEAD)" \
    || die "branch has diverged from origin/$BRANCH and cannot fast-forward — resolve manually"
fi

AHEAD="$(git rev-list --count "origin/$BRANCH..HEAD")"
[ "$AHEAD" -eq 0 ] && ok "no unpushed commits" || meh "$AHEAD unpushed commit(s) on $BRANCH"

# ── 4. Standard gates ─────────────────────────────────────────────────────────
if [ "${SKIP_GATES:-0}" = "1" ]; then
  step "standard gates"
  meh "SKIP_GATES=1 — format/typecheck/lint/test not run"
else
  step "standard gates (uncached)"
  if pnpm --silent format:check >/tmp/verify-fmt.log 2>&1; then ok "format:check"; else no "format:check (see /tmp/verify-fmt.log)"; fi
  if pnpm exec turbo run typecheck --force >/tmp/verify-tc.log 2>&1; then ok "typecheck"; else no "typecheck (see /tmp/verify-tc.log)"; fi
  if pnpm exec turbo run lint --force >/tmp/verify-lint.log 2>&1; then ok "lint"; else no "lint (see /tmp/verify-lint.log)"; fi
  if pnpm exec turbo run test --force >/tmp/verify-test.log 2>&1; then ok "test"; else no "test (see /tmp/verify-test.log)"; fi
fi

# ── 5. The issue's own suites ─────────────────────────────────────────────────
step "issue-#$ISSUE suites"
printf '  Issue text can specify arbitrary executables and arguments. Review before approving:\n'
for suite in "${SUITES[@]}"; do printf '  → %s\n' "$suite"; done

# Reject shell syntax before granting or asking for trust. No expansion or shell
# interpretation occurs. This is not an executable allowlist or a sandbox.
unsafe=0
for suite in "${SUITES[@]}"; do
  if [ -z "$suite" ] || [[ ! "$suite" =~ ^[a-zA-Z0-9_./:@+=,%\ -]+$ ]]; then
    no "unsupported shell syntax or empty suite: $suite"
    unsafe=1
  fi
done
[ "$unsafe" -eq 0 ] || die "unsafe suite syntax; no issue suites were run"

if [ "$TRUST_ISSUE_SUITES" -ne 1 ]; then
  if [ ! -t 0 ] || [ ! -r /dev/tty ] || [ ! -w /dev/tty ]; then
    die "issue suites require interactive approval or --trust-issue-suites after inspection"
  fi
  printf '  Type RUN to trust and execute these issue-authored commands: ' > /dev/tty
  if ! IFS= read -r approval < /dev/tty || [ "$approval" != RUN ]; then
    die "issue suites not approved; no issue suites were run"
  fi
fi

for suite in "${SUITES[@]}"; do
  read -r -a argv <<< "$suite"
  printf '  → %s\n' "$suite"
  if "${argv[@]}" >/tmp/verify-suite.log 2>&1; then
    ok "suite passed"
  else
    no "suite failed"
    tail -20 /tmp/verify-suite.log | sed 's/^/      /'
  fi
done

# ── 6. Summary ────────────────────────────────────────────────────────────────
step "summary"
printf '  PASS %d   FAIL %d   SKIP %d\n' "$pass" "$fail" "$skip"
if [ "$fail" -gt 0 ] || [ "$skip" -gt 0 ]; then
  printf '\n\033[31m✘ issue #%s is NOT verified\033[0m\n' "$ISSUE"
  exit 1
fi
printf '\n\033[32m✔ issue #%s verified on %s @ %s\033[0m\n' \
  "$ISSUE" "$BRANCH" "$(git rev-parse --short HEAD)"
exit 0

# ─────────────────────────────────────────────────────────────────────────────
# The block to paste into an issue body (it is invisible when rendered):
#
# <!-- verify
# branch = arena/34eab051-partspeddle
# suite = pnpm --filter @partspeddle/auth-service test:bdd
# suite = pnpm --filter @partspeddle/auth-service test
# suite = pnpm --filter @partspeddle/infra-check test
# -->
#
# Rules:
#   * one `branch =` line, exactly the branch that carries the work
#   * one `suite =` line per command that must pass; order is preserved
#   * suite commands are untrusted and must be reviewed before explicit approval
#   * the block is the definition of done for `verify-issue.sh`; if it is absent
#     the script exits non-zero rather than reporting a vacuous success
