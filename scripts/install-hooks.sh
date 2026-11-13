#!/usr/bin/env bash
# Installs the tracked hooks in .githooks/ by pointing git at them.
# Idempotent. Run once per clone: ./scripts/install-hooks.sh
set -euo pipefail
ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"
chmod +x .githooks/* 2>/dev/null || true

# `prepare: husky install` resets core.hooksPath to .husky/_, which silently
# disables .githooks. Install into whichever directory git is actually using.
if [ -d .husky ]; then
  mkdir -p .husky
  printf '#!/usr/bin/env sh\n. "$(dirname "$0")/../.githooks/pre-push"\n' > .husky/pre-push
  chmod +x .husky/pre-push
  printf '✔ husky detected: .husky/pre-push now delegates to .githooks/pre-push\n'
else
  git config core.hooksPath .githooks
fi
printf '✔ hooks installed: core.hooksPath=%s\n' "$(git config core.hooksPath 2>/dev/null || echo '(husky default)')"
printf '  active hooks: %s\n' "$(ls .githooks | tr '\n' ' ')"
