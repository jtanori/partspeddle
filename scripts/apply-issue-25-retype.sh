#!/usr/bin/env bash
#
# apply-issue-25-retype.sh — re-type issue #25 as a decision issue.
#
# The agent's GitHub token can comment on pull requests but not on issues
# ("Resource not accessible by integration", 403 on both the comment and the
# PATCH), so the amendment is applied from a checkout that is authenticated as a
# human. Everything it needs is embedded here: no other file has to exist.
#
#   ./scripts/apply-issue-25-retype.sh            # apply
#   DRY_RUN=1 ./scripts/apply-issue-25-retype.sh  # print, change nothing
#
# Idempotent enough to re-run: the comment is posted each time (re-read it before
# running twice), while the title, body and labels converge on one state.
set -euo pipefail

REPO="${REPO:-jtanori/partspeddle}"
ISSUE="${ISSUE:-25}"
DRY_RUN="${DRY_RUN:-0}"

comment_file="$(mktemp)"
body_file="$(mktemp)"
trap 'rm -f "$comment_file" "$body_file"' EXIT

# The heredocs write to files and the variables are read back. `var=$(cat <<EOF ...)`
# parses in bash 5 and not in 3.2 (macOS /bin/bash), which is where this runs.
cat > "$comment_file" <<'COMMENT_EOF'
Re-typing this: two claims in the body are not true of the current tree, and what remains is a decision rather than a defect.

1. **There is no `INSERT INTO listings` anywhere.** `grep -rn "INTO listings" --include=*.rs --include=*.ts --include=*.sql .` returns nothing. The four raw inserts in the engine are `oem_parts` (`import_inventory.rs:246`), **`"Listing"`** (`import_inventory.rs:268`), `part_categories` (`importers/categories.rs:162`) and `vehicles` (`importers/nhtsa.rs:199`).
2. **The importer quotes the table and its camelCase columns.** `import_inventory.rs:268` is `INSERT INTO "Listing" (id, "sellerId", "vehicleId", "partCategoryId", "oemPartNumber", ...)` — it targets the table Prisma actually created, so it does not fail. The `relation "listings" does not exist` in the body is history.
3. **The doc comment this cites does not exist.** There is no paragraph in `import_inventory.rs` recording that failure.
4. **The obvious fix is rejected on purpose.** `node scripts/check-fitment-parity.mjs` exits 0, "6 fitment tables match schema.prisma exactly". Add `@@map("listings")` to `model Listing` and it exits 1 with `✖ Listing: @@map("listings") has no CREATE TABLE in the DDL`, because that check treats every `@@map` as a claim that the fitment engine's DDL owns the table. `listings` is Prisma-owned, so the fix needs an explicit carve-out, not a loosening.

Nothing fails today. What is left is a convention split — six engine tables are mapped to snake_case so raw SQL can be unquoted, `Listing` is not, so the one query that touches it must quote everything — plus a gate that makes the obvious fix fail. That is a decision to record, and it should land with #6: the CSV importer will be the first non-engine writer of `listings`, and whoever writes that SQL will hit this.

Body rewritten around three options with a recommendation. I also dropped `P1-high` to `P2-medium` and `type:bug` to `question` — nothing is broken — which is easy to disagree with.
COMMENT_EOF

comment="$(cat "$comment_file")"

cat > "$body_file" <<'BODY_EOF'
## Summary

Six tables are owned by `engines/fitment-engine` and queried with raw, unquoted SQL, so `schema.prisma` maps each of them to a lowercase name (`vehicles`, `part_categories`, `oem_parts`, `fitment`, `interchange`, `vin_cache`). `Listing` is not mapped: Prisma created `"Listing"`, and the one engine query that reaches it must quote the table and every camelCase column.

Nothing fails today. This is a convention split that the next person to write raw SQL against `listings` will trip over, plus a schema test that rejects the obvious fix by design. It should be decided with #6, which will be the first non-engine writer of `listings`.

## What is true today (verified 2026-11-13)

| Claim | Evidence |
| --- | --- |
| No writer targets an unmapped `listings` | `grep -rn "INTO listings" --include=*.rs --include=*.ts --include=*.sql .` → no matches |
| The importer quotes | `engines/fitment-engine/src/bin/import_inventory.rs:268` → `INSERT INTO "Listing" (id, "sellerId", ...)` |
| The other raw inserts are on mapped tables | `oem_parts` (`import_inventory.rs:246`), `part_categories` (`importers/categories.rs:162`), `vehicles` (`importers/nhtsa.rs:199`) |
| `Listing` is unmapped | `packages/db/prisma/schema.prisma:307` — no `@@map`; the six mapped models each carry one |
| The naive fix fails a gate | `node scripts/check-fitment-parity.mjs` → rc 0; with `@@map("listings")` added → rc 1, `✖ Listing: @@map("listings") has no CREATE TABLE in the DDL` |

That last row is the constraint: the parity check exists so `prisma migrate` cannot drop a table the engine owns, and it treats every `@@map` as a claim that the engine DDL creates that table.

## The decision

**A. Keep quoting, and say so.** No code change. `Listing` keeps Prisma's name; raw SQL against it quotes the table and every column. Cost: nothing enforces the quoting, so the failure returns silently if someone writes `into listings`.

**B. Map the table only.** `@@map("listings")`, a rename migration, and an explicit engine-owned list in the parity check. The importer becomes `INSERT INTO listings ("sellerId", ...)`. Cost: the win is partial — columns stay camelCase until each gets `@map`, so the query is still half-quoted while looking like it is not.

**C. Map the table and every column.** B plus `@map` on the camelCase columns of `Listing` (and `ListingImage` if the importer reaches it), with a migration that renames in place. Raw SQL is then fully lowercase, matching the six engine tables. Cost: the largest diff, and every rename is a chance to break a query or a `prisma migrate` against a populated database.

**Recommendation: C, shipped with #6** — but only if #6 writes listings through raw SQL. If it goes through Prisma, **A** is the honest answer and this issue closes with the convention stated in the schema comment. B is the one to avoid: it buys a table-name consistency it cannot keep at the column level.

## Definition of Done

- [ ] The decision is recorded here as one of A/B/C, with the reasoning for the rejections.
- [ ] If B or C: a migration that renames in place (`ALTER TABLE "Listing" RENAME TO listings`, and for C a `RENAME COLUMN` per field) — not `db push`.
- [ ] If B or C: `scripts/check-fitment-parity.mjs` gains an explicit engine-owned table list, and its comment says why a Prisma-owned `@@map` is not a parity claim. `infra-check#test` stays green.
- [ ] If A: the convention is stated next to `model Listing`, so the next writer knows to quote.
- [ ] A test that fails before it passes — for C, the importer run against a one-row CSV writing a listing whose columns are then queried unquoted.

## What this does not cover

Production data. A rename on a populated database needs the migration above plus `prisma migrate deploy` on the target.

<!-- verify
branch = main
suite = node scripts/check-fitment-parity.mjs
-->
BODY_EOF

body="$(cat "$body_file")"

title='[DECISION] Fitment tables are mapped snake_case; Listing is the exception'

say() { printf '%s\n' "$*"; }
run() {
  if [ "$DRY_RUN" = "1" ]; then
    say "  would run: $*"
  else
    "$@"
  fi
}

say "issue #$ISSUE in $REPO"
say "  current title: $(gh issue view "$ISSUE" --repo "$REPO" --json title --jq .title)"
say "  new title:     $title"
say ""

if [ "$DRY_RUN" = "1" ]; then
  say "DRY RUN — nothing below is sent."
  say ""
  say "--- comment ---"
  printf '%s\n' "$comment"
  say ""
  say "--- body ---"
  printf '%s\n' "$body"
  exit 0
fi

say "step  comment"
gh issue comment "$ISSUE" --repo "$REPO" --body "$comment"

say "step  title and body"
gh api -X PATCH "repos/$REPO/issues/$ISSUE" -f title="$title" -f body="$body" >/dev/null
say "      ok"

say "step  labels"
current_labels=$(gh api "repos/$REPO/issues/$ISSUE/labels" --jq '.[].name')
for label in P1-high type:bug; do
  if printf '%s\n' "$current_labels" | grep -qx "$label"; then
    gh api -X DELETE "repos/$REPO/issues/$ISSUE/labels/$label" >/dev/null
    say "      removed $label"
  else
    say "      already absent: $label"
  fi
done
for label in P2-medium question amended; do
  gh api -X POST "repos/$REPO/issues/$ISSUE/labels" -f "labels[]=$label" >/dev/null
  say "      added $label"
done

say ""
say "result"
gh issue view "$ISSUE" --repo "$REPO" --json number,title,labels --jq '"  #\(.number) \(.title)\n  labels: \([.labels[].name]|join(", "))"'
say "  comments: $(gh issue view "$ISSUE" --repo "$REPO" --json comments --jq '.comments|length')"
