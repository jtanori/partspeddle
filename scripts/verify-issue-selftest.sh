#!/usr/bin/env bash
# Exercise the verifier against a disposable repository and local bare remote.
set -uo pipefail
ROOT="$(git rev-parse --show-toplevel)"
SOURCE="${1:-$ROOT/scripts/verify-issue.sh}"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
pass=0; fail=0
check() {
  if "$@"; then printf '  PASS %s\n' "$description"; pass=$((pass+1));
  else printf '  FAIL %s\n' "$description"; fail=$((fail+1)); fi
}
git init --quiet --bare "$TMP/remote.git" || exit 1
git init --quiet -b main "$TMP/repo" || exit 1
cp "$SOURCE" "$TMP/repo/verify-issue.sh"
git -C "$TMP/repo" config user.name 'Verifier test'
git -C "$TMP/repo" config user.email 'verifier@example.invalid'
git -C "$TMP/repo" add verify-issue.sh
git -C "$TMP/repo" commit --quiet -m 'test fixture' || exit 1
git -C "$TMP/repo" remote add origin "$TMP/remote.git"
git -C "$TMP/repo" push --quiet -u origin main || exit 1
# Test doubles for the standard gates in this isolated verifier contract test.
mkdir -p "$TMP/bin"
printf '#!/usr/bin/env bash\nexit 0\n' > "$TMP/bin/pnpm"
chmod +x "$TMP/bin/pnpm"
body() { printf '<!-- verify\nbranch = main\nsuite = %s\n-->\n' "$1" > "$TMP/body"; }
run() { (cd "$TMP/repo" && PATH="$TMP/bin:$PATH" BODY_FILE="$TMP/body" SKIP_GATES="${SKIP_GATES:-0}" bash ./verify-issue.sh 1 "$@" </dev/null >"$TMP/out" 2>&1); }

body "touch $TMP/executed"
if run; then status=0; else status=$?; fi
description='no approval exits nonzero' ; check test "$status" -ne 0
description='no approval leaves command unexecuted' ; check test ! -e "$TMP/executed"

body true
if run --trust-issue-suites; then status=0; else status=$?; fi
description='explicitly trusted passing suite succeeds' ; check test "$status" -eq 0

body false
if run --trust-issue-suites; then status=0; else status=$?; fi
description='explicitly trusted failing suite fails' ; check test "$status" -ne 0

body "true; touch $TMP/injected"
if run --trust-issue-suites; then status=0; else status=$?; fi
description='shell metacharacters are rejected' ; check test "$status" -ne 0
description='rejected injection creates no marker' ; check test ! -e "$TMP/injected"

body "touch $TMP/trusted"
if run --trust-issue-suites; then status=0; else status=$?; fi
description='explicit trust runs a plain arbitrary executable' ; check test "$status" -eq 0
description='explicit trust is not a sandbox' ; check test -e "$TMP/trusted"

body true
if SKIP_GATES=1 run --trust-issue-suites; then status=0; else status=$?; fi
description='skipping standard gates never reports verification' ; check test "$status" -ne 0
description='skipped gates do not print verified' ; check grep -q 'NOT verified' "$TMP/out"

git -C "$TMP/repo" commit --quiet --allow-empty -m 'unpushed work' || exit 1
if run --trust-issue-suites; then status=0; else status=$?; fi
description='unpushed commit never reports verification of remote tip' ; check test "$status" -ne 0
description='unpushed commit does not print verified' ; check grep -q 'NOT verified' "$TMP/out"

printf '\n  PASS %d   FAIL %d\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
