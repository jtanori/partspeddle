#!/usr/bin/env bash
# Append keys present in .env.example but missing from .env.
#
# Never modifies an existing key and never reorders the file: local values
# (real secrets, changed ports) must survive. Prints exactly what it added.
set -euo pipefail

example=".env.example"
target=".env"

[ -f "$example" ] || { echo "✖ $example not found — run from the repo root"; exit 1; }
[ -f "$target" ]  || { echo "✖ $target not found — run 'make setup' first"; exit 1; }

# Keys already defined in .env (ignore comments/blank lines).
existing="$(grep -oE '^[A-Za-z_][A-Za-z0-9_]*=' "$target" | tr -d '=' | sort -u)"

added=0
while IFS= read -r line; do
  # Skip comments and blanks.
  case "$line" in ''|'#'*) continue ;; esac
  case "$line" in *=*) ;; *) continue ;; esac

  key="${line%%=*}"
  if printf '%s\n' "$existing" | grep -qx "$key"; then
    continue
  fi

  if [ "$added" -eq 0 ]; then
    printf '\n# ── added by make env-sync (missing from .env) ──\n' >> "$target"
  fi
  printf '%s\n' "$line" >> "$target"
  echo "  + $key"
  added=$((added + 1))
done < "$example"

if [ "$added" -eq 0 ]; then
  echo "✔ .env already defines every key in .env.example"
else
  echo "✔ added $added key(s) to .env — existing values untouched"
fi
