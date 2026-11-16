## Summary

`engines/fitment-engine/src/bin/import_inventory.rs` inserts into `listings`
(raw, unquoted). The Prisma schema has no `@@map("listings")` on `model
Listing`, so the table Prisma creates is `"Listing"` — case-sensitive, quoted.
Postgres folds the importer's unquoted identifier to `listings`, which does not
exist, so every import fails with:

    ERROR:  relation "listings" does not exist at character 13
    STATEMENT:  INSERT INTO listings (seller_id, vehicle_id, oem_part_number,
                title, price, status, condition) VALUES (...)

## Why this is a real inconsistency, not a setup problem

The schema explains the mechanism itself, next to the fitment models:

> These four tables are owned by `engines/fitment-engine`, which queries them
> with raw, unquoted SQL (`FROM vehicles`, `INTO oem_parts`, …). Postgres folds
> unquoted identifiers to lowercase, while Prisma's default table name is the
> model name verbatim ("Vehicle"). The explicit @@map calls below are what make
> the two agree — remove them and every engine query fails at runtime with
> `relation "vehicles" does not exist`.

`vehicles`, `oem_parts` and `part_categories` are mapped. `Listing` is not, yet
the importer writes to it. 26 models exist and 6 are mapped; `listings` is the
one the engine touches without a mapping.

## Evidence

- `packages/db/prisma/schema.prisma`: `model Listing` has `@@index` entries and
  no `@@map`.
- `engines/fitment-engine/src/bin/import_inventory.rs:246` inserts into
  `oem_parts`, and its own doc comment records the `relation "listings" does
not exist` failure as the reason it stopped using compile-time-checked
  queries.
- Postgres log, `INSERT INTO listings …` at character 13.
- `prisma db push` reports "The database is already in sync with the Prisma
  schema", which is correct: `"Listing"` exists. The importer is asking for a
  different table.

## Falsifiability

Run the importer against the local database with a one-row CSV. It fails today
with `relation "listings" does not exist`. After the fix it inserts and the row
is visible. Do not accept "db push says in sync" as evidence of anything.

## Definition of Done

- [ ] A decision recorded: map `Listing` to `listings`, or change the importer
      to target `"Listing"` with quoted identifiers. Mapping matches the
      existing convention for the other engine-owned tables.
- [ ] If mapping: a migration that renames the table without losing rows
      (`ALTER TABLE "Listing" RENAME TO listings`), not a fresh `db push`.
- [ ] A test that fails before and passes after — the importer run above, or a
      schema test asserting every engine-owned table is mapped.
- [ ] The Rust importer's doc comment updated: the "relation does not exist"
      paragraph becomes history rather than a standing workaround.

## What this does not cover

Production data. A rename on a populated database needs the migration above and
a `prisma migrate deploy` on the target, not `db push`.

<!-- verify
branch = main
suite = cargo test --manifest-path engines/fitment-engine/Cargo.toml
-->
