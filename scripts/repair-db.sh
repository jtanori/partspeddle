#!/usr/bin/env bash
#
# repair-db.sh — diagnose the local Postgres, then repair it on request.
#
#   ./scripts/repair-db.sh              # read-only diagnosis, changes nothing
#   ./scripts/repair-db.sh --apply      # create the test database and migrate
#   ./scripts/repair-db.sh --apply --seed  # ... then seed
#
# What it is looking for, from the container log:
#
#   Role "postgres" does not exist
#       The compose file creates POSTGRES_USER=pp_user. A client connecting as
#       `postgres` is reading a stale DATABASE_URL. .env.example is correct.
#
#   relation "listings" does not exist
#       The schema is absent in that database: migrations were never applied
#       there, or a reset dropped them.
#
#   DROP TABLE _prisma_migrations
#       `prisma migrate reset` ran. It drops the ledger first; unless migrations
#       are re-applied afterwards, the database is left empty.
#
#   Database directory appears to contain a database; Skipping initialization
#       The volume predates the current env. Init scripts run only on first
#       init, so a changed POSTGRES_USER has no effect on an existing volume.
#
# The non-destructive path is the default: diagnose, then apply migrations to the
# existing volume. Nothing here removes a volume. If the volume is genuinely
# corrupt, the remedy is `docker compose down -v && make setup`, which deletes
# local data and is deliberately not automated.
set -uo pipefail

cd "$(git rev-parse --show-toplevel 2>/dev/null)" 2>/dev/null || {
  echo "repair-db: not inside a git repository" >&2
  exit 2
}

APPLY=0
SEED=0
for arg in "$@"; do
  case "$arg" in
    --apply) APPLY=1 ;;
    --seed) SEED=1 ;;
    -h|--help) sed -n '2,28p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "repair-db: unknown flag $arg (try --help)" >&2; exit 2 ;;
  esac
done

[ -f .env ] || { echo "repair-db: no .env — run 'cp .env.example .env' first" >&2; exit 2; }

URL="$(grep -E '^DATABASE_URL=' .env | head -1 | sed 's/^DATABASE_URL=//; s/^"//; s/"$//')"
[ -n "$URL" ] || { echo "repair-db: DATABASE_URL not set in .env" >&2; exit 2; }

# The heredoc stays at command level: a heredoc inside `$( ... )` parses in bash 5
# and not in 3.2 (macOS /bin/bash). Caught by the bash-3.2 preflight scan.
parsed_file="$(mktemp)"
trap 'rm -f "$parsed_file"' EXIT
python3 - "$URL" > "$parsed_file" <<'PY'
import sys
from urllib.parse import urlparse
u = urlparse(sys.argv[1])
print(u.username or "", u.password or "", u.hostname or "", u.port or 5432,
      (u.path or "/").lstrip("/"))
PY
parsed="$(cat "$parsed_file")"
DB_USER="$(printf '%s' "$parsed" | cut -d' ' -f1)"
DB_HOST="$(printf '%s' "$parsed" | cut -d' ' -f3)"
DB_PORT="$(printf '%s' "$parsed" | cut -d' ' -f4)"
DB_NAME="$(printf '%s' "$parsed" | cut -d' ' -f5)"

echo "repair-db: DATABASE_URL targets $DB_USER@$DB_HOST:$DB_PORT/$DB_NAME"

if [ "$DB_USER" = "postgres" ]; then
  echo "  FAIL   .env connects as 'postgres', but the container creates 'pp_user'." >&2
  echo "         That is the 'Role \"postgres\" does not exist' line in the log." >&2
  echo "         Fix: set DATABASE_URL to the value in .env.example, then re-run." >&2
  exit 1
fi

psql_do() {
  docker compose exec -T postgres psql -U "$DB_USER" -d "$1" -v ON_ERROR_STOP=1 -c "$2" 2>&1
}

# For values that get parsed: -tA drops the header rule and the column padding.
# Without it, " Listing " never equals "Listing" and a healthy database reads as
# empty — which is exactly the false alarm this replaces.
psql_val() {
  docker compose exec -T postgres psql -U "$DB_USER" -d "$1" -tA -c "$2" 2>/dev/null
}

for extra in packages/db/.env packages/db/prisma/.env; do
  if [ -f "$extra" ]; then
    extra_url="$(grep -E '^DATABASE_URL=' "$extra" | head -1 | sed 's/^DATABASE_URL=//; s/^"//; s/"$//')"
    if [ "$extra_url" != "$URL" ]; then
      echo "  warn   $extra sets a different DATABASE_URL:" >&2
      echo "           $extra_url" >&2
      echo "         Prisma loads that file when it runs from packages/db, so it can" >&2
      echo "         report a database as 'in sync' while this script checks another." >&2
    fi
  fi
done

echo "  step   container"
docker compose ps postgres 2>&1 | tail -2 || { echo "  FAIL   docker compose unavailable" >&2; exit 1; }

echo "  step   connectivity"
if ! psql_do "$DB_NAME" 'select 1' >/dev/null 2>&1; then
  echo "  FAIL   cannot connect to $DB_NAME as $DB_USER" >&2
  echo "         If the container is up, the role or database is missing:" >&2
  echo "         the volume was initialised before the current env." >&2
  exit 1
fi
echo "         ok"

echo "  step   schema"
TABLES="$(psql_val "$DB_NAME" "select table_name from information_schema.tables where table_schema='public' order by 1")"
TABLE_COUNT="$(printf '%s\n' "$TABLES" | grep -c . || true)"
if printf '%s\n' "$TABLES" | grep -qx 'Listing'; then
  echo "         \"Listing\" present — $(printf '%s\n' "$TABLES" | grep -cx 'Listing') table, $TABLE_COUNT in public"
  echo "         (Prisma's default name: model Listing has no @@map)"
  SCHEMA_OK=1
elif printf '%s\n' "$TABLES" | grep -qix 'listings'; then
  echo "         listings present (mapped), $TABLE_COUNT tables in public"
  SCHEMA_OK=1
else
  echo "         neither \"Listing\" nor listings is present ($TABLE_COUNT tables in public)"
  SCHEMA_OK=0
fi
if printf '%s\n' "$TABLES" | grep -qx 'Listing' && ! printf '%s\n' "$TABLES" | grep -qx 'listings'; then
  echo "         note: the fitment importer writes unquoted INTO listings, which"
  echo "         Postgres folds to lowercase, so it cannot see \"Listing\". That is"
  echo "         a schema mapping gap, not a database fault — issue #25."
fi

echo "  step   migration ledger"
if psql_do "$DB_NAME" 'select count(*) from _prisma_migrations' >/dev/null 2>&1; then
  count="$(psql_do "$DB_NAME" 'select count(*) from _prisma_migrations' | sed -n '3p' | tr -d ' ')"
  echo "         present ($count applied)"
  LEDGER_OK=1
else
  echo "         _prisma_migrations MISSING — a reset dropped it and nothing re-applied"
  LEDGER_OK=0
fi

echo "  step   test database"
if psql_do postgres "select 1 from pg_database where datname = 'partspeddle_test'" | grep -q 1; then
  echo "         partspeddle_test present"
  TEST_OK=1
else
  echo "         partspeddle_test MISSING (init scripts run only on first init)"
  TEST_OK=0
fi

echo
if [ "$SCHEMA_OK" -eq 1 ] && [ "$LEDGER_OK" -eq 1 ] && [ "$TEST_OK" -eq 1 ]; then
  echo "  ✔ database looks consistent; no wipe needed"
  exit 0
fi

if [ "$APPLY" -eq 0 ]; then
  echo "  ✘ inconsistent. Re-run with --apply to fix without deleting the volume."
  exit 1
fi

if [ "$TEST_OK" -eq 0 ]; then
  echo "  apply  create partspeddle_test"
  psql_do postgres "CREATE DATABASE partspeddle_test" || exit 1
fi

MIGRATION_FILES="$(git ls-files 'packages/db/prisma/migrations/*/migration.sql' | wc -l | tr -d ' ')"
LEDGER_ROWS="$(psql_do "$DB_NAME" 'select count(*) from _prisma_migrations' 2>/dev/null | sed -n '3p' | tr -d ' ')"

if [ "${MIGRATION_FILES:-0}" -gt 0 ]; then
  echo "  apply  prisma migrate deploy ($MIGRATION_FILES migration files)"
  pnpm --filter @partspeddle/db migrate:deploy || {
    echo "  FAIL   migrate:deploy failed — read its output above" >&2
    exit 1
  }
else
  # No migration files are committed, so `migrate deploy` has nothing to apply
  # and the ledger cannot describe this schema. schema.prisma is the source of
  # truth here; db push syncs it.
  echo "  note   no migration files are committed in this repository"
  echo "         (packages/db/prisma/ has schema.prisma and seed.ts only),"
  echo "         yet the ledger records ${LEDGER_ROWS:-?} applied migration(s) —"
  echo "         a migration that exists nowhere. That is why migrate:deploy"
  echo "         cannot recreate the schema."
  echo "  apply  prisma db push (sync schema.prisma to the database)"
  pnpm --filter @partspeddle/db exec prisma db push --skip-generate || {
    echo "  FAIL   db push failed — read its output above" >&2
    exit 1
  }
fi

if [ "$SEED" -eq 1 ]; then
  echo "  apply  seed"
  pnpm --filter @partspeddle/db seed || { echo "  FAIL   seed" >&2; exit 1; }
fi

echo "  re-check"
echo "  step   schema"
psql_do "$DB_NAME" '\dt' | grep -E 'listings|_prisma_migrations' | sed 's/^/         /' || true
echo
echo "  ✔ applied. If 'listings' is listed above, the volume is healthy."
echo
if [ "${MIGRATION_FILES:-0}" -eq 0 ] && [ "${LEDGER_ROWS:-0}" -gt 0 ]; then
  echo "  note   _prisma_migrations still records a migration with no file. It does"
  echo "         not affect db push, but 'prisma migrate dev' will report it as"
  echo "         drift. To clear it, deliberately:"
  echo "           docker compose exec postgres psql -U $DB_USER -d $DB_NAME \\"
  echo "             -c 'DROP TABLE _prisma_migrations'"
fi
