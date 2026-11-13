#!/usr/bin/env bash
# Install the tracked Git hooks. Run after husky install, which resets hooksPath.
# This intentionally sets core.hooksPath to .githooks for this checkout.
set -euo pipefail
ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"
chmod +x .githooks/* 2>/dev/null || true
git config --local core.hooksPath .githooks
printf '✔ hooks installed: core.hooksPath=%s\n' "$(git config --local core.hooksPath)"
printf '  active hooks: %s\n' "$(ls .githooks | tr '\n' ' ')"
