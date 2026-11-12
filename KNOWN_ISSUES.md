# Known Issues

Found while getting `make setup` to run end to end. Ordered by what blocks you
next, not by severity.

Run `make check` to see the state of everything that can be verified locally
without a database.

---

## Fixed in this branch

| Issue                                                                            | Fix                                                         |
| -------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `make setup` called `cargo run --bin seed-taxonomy`, a binary that never existed | `a0d01c1` — replaced with `fitment-seed` / `fitment-import` |
| `.env` empty on first run (`-include` parses before `env:` creates it)           | `7e746e4` — recipes source `.env` themselves                |
| No service loaded `.env`; `DATABASE_URL` undefined, Stripe threw at import       | `7e746e4` — `@partspeddle/config/load-env` preload          |
| Typesense healthcheck used `wget`, which its image does not ship                 | `55294c1` — bash `/dev/tcp` probe                           |
| `/** ... */` block comment inside `enum OrderStatus` → P1012                     | `fix(schema)` — `//` comment                                |
| `--wait` covered only 2 of 4 dependencies                                        | `7e746e4`                                                   |
| LocalStack ignored its data volume without `PERSISTENCE=1`                       | `7e746e4`                                                   |

---

## Open

### 1. Fitment tables do not exist in this branch's schema

**Blocks:** `make fitment-seed`, `make fitment-import`, and every fitment route
in `engines/fitment-engine`.

The Rust engine queries five tables by raw SQL:

| Table             | In `schema.prisma`?                                                                   |
| ----------------- | ------------------------------------------------------------------------------------- |
| `listings`        | No — model is `Listing`, and Prisma maps that to `"Listing"` (quoted, case-sensitive) |
| `vehicles`        | No                                                                                    |
| `oem_parts`       | No                                                                                    |
| `part_categories` | No                                                                                    |
| `fitment`         | No                                                                                    |

Two separate problems:

1. **Four models are missing entirely.** `main` has `Vehicle`, `PartCategory`,
   `OemPart`, `Fitment`, `Interchange`, `VinCache`; this branch does not.
2. **Case mismatch.** Prisma's default table name is the model name verbatim
   (`"Listing"`), but the Rust SQL is unquoted snake_case (`listings`). Postgres
   folds unquoted identifiers to lowercase, so these can never match. Every
   model the Rust code touches needs an explicit `@@map("snake_case")`.

No TypeScript code touches these tables, so the TS suite is unaffected — this
fails only at runtime.

### 2. Rust code has never been compiled

There is no Rust toolchain in the development sandbox, so `cargo test
--workspace` and all eight engine binaries are unverified. Expect compile
errors on first build.

### 3. No Prisma migrations yet

`packages/db/prisma/migrations/` does not exist. The first `make setup` runs
`migrate dev --name init` and creates it. Commit the result.

### 4. `seed.ts` is a stub

`packages/db/prisma/seed.ts` logs and exits. No fixture data is loaded.

### 5. `search-indexer` serves only `/health`

`/admin/schema` and `/admin/reindex` are not implemented; the Makefile targets
report that instead of failing.

### 6. `loadEnv()` in `@partspeddle/config` is never called

It validates env vars with zod but nothing imports it, so a missing or
malformed variable is not caught at boot. Wiring it in would fail fast — but
it would also reject the current `.env.example` defaults, so it needs the
example values updated first.

---

## Verification gaps in this environment

These could not be exercised here; each needs a machine with the relevant
infrastructure:

- `cargo test` / `cargo build` — no Rust toolchain
- `docker compose up` — no Docker
- `prisma migrate` / `prisma generate` — engine download blocked
- `RUN_INTEGRATION=1` database tests — no Postgres
