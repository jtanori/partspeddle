#!/usr/bin/env bash
#
# pre-commit-selftest.sh — prove .githooks/pre-commit can actually refuse.
#
# A hook that never blocks is decoration, and a hook that blocks ordinary work
# gets `--no-verify` within a week and is worse than nothing. Both halves are
# tested here: the stale-base tree must be refused, and a deliberate `git rm`
# must pass.
#
#   ./scripts/pre-commit-selftest.sh
#
set -uo pipefail

ROOT="$(git rev-parse --show-toplevel)"
HOOK="$ROOT/.githooks/pre-commit"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

PASS=0
FAIL=0
ok() {
  PASS=$((PASS + 1))
  printf '  ✓ %s\n' "$1"
}
bad() {
  FAIL=$((FAIL + 1))
  printf '  ✘ %s\n' "$1"
}

# A repo with a simulated `origin/main` and a tracking branch, so the hook has
# something to compare against without touching a network.
mkrepo() {
  local dir="$TMP/$1"
  git init -q "$dir"
  cd "$dir" || exit 1
  git config user.email selftest@example.com
  git config user.name selftest
  git config commit.gpgsign false
  printf 'a\n' > a.txt
  printf 'b\n' > b.txt
  git add a.txt b.txt
  git commit -qm base
  # A configured remote makes refs/remotes/origin/main a real remote-tracking
  # branch; without it `git branch --set-upstream-to` refuses and the hook is
  # left with no upstream to compare against — which is how this fixture first
  # passed case 1 while testing nothing.
  git remote add origin "file://$dir/.origin"
  git update-ref refs/remotes/origin/main HEAD
  git checkout -qb work
  git branch --set-upstream-to=origin/main work >/dev/null 2>&1
}

# run the hook in the current directory; echoes its exit status
run_hook() {
  bash "$HOOK" >/dev/null 2>&1
  echo $?
}

[ -x "$HOOK" ] || {
  printf '  ✘ hook is not executable: %s\n' "$HOOK"
  printf 'PASS 0  FAIL 1\n'
  exit 1
}

# 1 — a stale base: upstream has a file the staged tree does not.
mkrepo stale
printf 'c\n' > c.txt
git add c.txt
git commit -qm 'upstream adds c'
git update-ref refs/remotes/origin/main HEAD
git reset -q --hard HEAD^
printf 'mine\n' > mine.txt
git add mine.txt
rc="$(run_hook)"
if [ "$rc" -eq 1 ]; then ok 'refuses a tree that drops a file the upstream has'; else bad "expected exit 1 on a stale base, got $rc"; fi

# 2 — the same tree, with the escape hatch.
rc="$(ALLOW_DELETE=1 bash "$HOOK" >/dev/null 2>&1; echo $?)"
if [ "$rc" -eq 0 ]; then ok 'ALLOW_DELETE=1 lets a deliberate deletion through'; else bad "expected exit 0 with ALLOW_DELETE=1, got $rc"; fi

# 3 — a deliberate `git rm` against an up-to-date base must not be blocked.
mkrepo legit
git rm -q b.txt
rc="$(run_hook)"
if [ "$rc" -eq 0 ]; then ok 'allows a deliberate git rm'; else bad "expected exit 0 on a git rm, got $rc"; fi

# 4 — no upstream: nothing to compare, so stay out of the way.
dir="$TMP/noup"
git init -q "$dir"
cd "$dir" || exit 1
git config user.email selftest@example.com
git config user.name selftest
git config commit.gpgsign false
printf 'x\n' > x.txt
git add x.txt
rc="$(run_hook)"
if [ "$rc" -eq 0 ]; then ok 'stays silent when the branch has no upstream'; else bad "expected exit 0 with no upstream, got $rc"; fi

printf '\nPASS %d  FAIL %d\n' "$PASS" "$FAIL"
[ "$FAIL" -eq 0 ]
