#!/usr/bin/env bash
# Installs the tracked hooks in .githooks/ by pointing git at them.
# Idempotent. Run once per clone: ./scripts/install-hooks.sh
set -euo pipefail
ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"
chmod +x .githooks/* 2>/dev/null || true
git config core.hooksPath .githooks
printf '✔ hooks installed: core.hooksPath=%s\n' "$(git config core.hooksPath)"
printf '  active hooks: %s\n' "$(ls .githooks | tr '\n' ' ')"
