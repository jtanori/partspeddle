# Known Issues

Found while getting `make setup` to run end to end. Ordered by what blocks you
next, not by severity.

Run `make check` to see the state of everything that can be verified locally
without a database.

---

## Fixed in this branch

| Issue                                                                              | Fix                                                          |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `make setup` called `cargo run --bin seed-taxonomy`, a binary that never existed   | `a0d01c1` — replaced with `fitment-seed` / `fitment-import`  |
| `.env` empty on first run (`-include` parses before `env:` creates it)             | `7e746e4` — recipes source `.env` themselves                 |
| No service loaded `.env`; `DATABASE_URL` undefined, Stripe threw at import         | `7e746e4` — `@partspeddle/config/load-env` preload           |
| Typesense healthcheck used `wget`, which its image does not ship                   | `55294c1` — bash `/dev/tcp` probe                            |
| `/** ... */` block comment inside `enum OrderStatus` → P1012                       | `fix(schema)` — `//` comment                                 |
| `--wait` covered only 2 of 4 dependencies                                          | `7e746e4`                                                    |
| LocalStack ignored its data volume without `PERSISTENCE=1`                         | `7e746e4`                                                    |
| Fitment models missing + wrong table/column names → every engine query 404         | `@@map`/`@map` on 6 models (below)                           |
| `import_inventory` wrote to non-existent `oem_parts` columns                       | corrected to `part_number_normalized` / `description`        |
| `ON CONFLICT (part_number_normalized)` had no UNIQUE index to target               | `uq_oem_parts_normalized` added to the DDL                   |
| NHTSA vehicle upsert could never dedupe: `NULL` never conflicts in Postgres        | partial unique index + matching `ON CONFLICT ... WHERE`      |
| Listings insert omitted NOT NULL `partCategoryId`; bound a UUID into a text column | category resolved by slug; `oemPartNumber` takes the part no |
| `NEW` / `SALVAGE` are not `PartCondition` labels → enum cast aborted import        | mapped to `NEW_OEM` / `FOR_PARTS_ONLY`                       |
| Five services had no `src/index.ts` though `dev`/`main` pointed at it              | shared `buildServiceApp` + per-service entry points          |
| Routes read `user.id` (undefined — JWT has `sub`) → unfiltered cross-tenant query  | `request.userId` + fail-closed 401 guards                    |
| `loadEnv()` validated but was never called                                         | called in each service's `main()`                            |
| `chat-service` `dev` pointed at `src/index.ts`; only `main.ts` existed             | renamed to `index.ts`                                        |
| Whole `/payments` prefix behind JWT → border scanner got 401, escrow unreleasable  | scanner scope mounted without the JWT guard                  |
| `Order` had no `seller`/`listing` relations, but payouts/history `include` them    | relations added + back-relations                             |
| `SellerProfile.platformFeePercent` did not exist, but checkout reads it            | added (nullable, falls back to 12%)                          |
| `preferredLang` is a `User` column but was written to `BuyerProfile`               | route splits the body across both models                     |
| `Address`/`SavedVehicle` `.create` omitted required `userId`                       | taken from the token                                         |
| `sqlx` lacked the `rust_decimal` feature → `Decimal: Decode` unsatisfied           | feature enabled (confidence is NUMERIC)                      |
| `Vehicle`/`SearchResult` were typed for main's TEXT/INTEGER schema                 | retyped to this branch's UUID/SMALLINT/NUMERIC DDL           |
| Unused `PgPool`, `Deserialize`, dead `QuoteRequest` fields (clippy)                | imports dropped / field set annotated                        |

---

## Open

### 1. Fitment schema is hand-maintained in two places

`engines/fitment-engine/migrations/20250101000001_initial_schema.sql` is the
authoritative DDL for `vehicles`, `part_categories`, `oem_parts`, `fitment`,
`interchange` and `vin_cache`. `schema.prisma` now models all six and matches
it column for column (checked by `make schema-check`), but the two are still
edited independently and can drift again.

`main` carries a competing Prisma migration set that `CREATE TABLE`s the same
six tables with different types (TEXT/UUID keys, `DOUBLE PRECISION` confidence).
Only one set can run, and this branch keeps its own — do **not** merge main's
migrations.

### 1b. `typecheck` needs a generated Prisma client

`make check` now runs `prisma generate` first (via `make db-generate`). Without
it, `@prisma/client` exports nothing, so every model access degrades to an
untyped surface: the checker passes while `include:`/`data:` objects quietly
disagree with `schema.prisma`. That is how the breakages above survived a green
build.

`tools/infra/src/schema-contract.test.ts` pins the schema half of those
contracts so it still fails without a generation step, but it cannot verify the
route half — run `make db-generate && pnpm typecheck` with network access.

### 2. Rust code has never been compiled

A toolchain appeared on 2026-11-17 — 1.99.1, the version `rust-toolchain.toml`
pins — and its first command, `cargo fmt --all --check` (the opening gate in
`.githooks/pre-push`), failed on every branch including `main`: nothing under
`engines/` had ever been through rustfmt. The formatting baseline now exists;
`scripts/rustfmt-baseline.sh` cuts that commit and records the before-state.

Compilation is still unverified. `cargo check --workspace --all-targets` and
`cargo test --workspace` have not been seen green, the files parse cleanly
(tree-sitter, 0 errors) but have not been type-checked, and eight engine
binaries have never been built. Expect compile errors on the first full build.

### 3. ~~No Prisma migrations~~ — fixed

The directory was generated by `make setup` and then ignored by a local
`.git/info/exclude` rule, so it never reached the repository while three
documents told people to commit it. `packages/db/prisma/migrations/` is now
tracked: the baseline as it was generated, plus `add_login_attempt` for the
table the baseline predates. `prisma migrate deploy` builds a correct database
from empty, and an existing dev database that applied the baseline picks up the
missing table instead of needing a reset.

### 4. `seed.ts` is a stub

`packages/db/prisma/seed.ts` logs and exits. No fixture data is loaded.

### 5. `search-indexer` serves only `/health`

`/admin/schema` and `/admin/reindex` are not implemented; the Makefile targets
report that instead of failing.

### 6. `image-service` is a library, not a service

It exposes no HTTP surface on purpose: uploads are handled by the Rust
`image-pipeline` engine on :5006, which the gateway proxies at `/api/v1/images`.
`schema.prisma` aside, `services/image-service/src/index.ts` re-exports the
validation helpers and there is deliberately no `dev` script.

## Verification gaps in this environment

These could not be exercised here; each needs a machine with the relevant
infrastructure:

- `cargo test` / `cargo build` — no Rust toolchain
- `docker compose up` — no Docker
- `prisma migrate` / `prisma generate` — engine download blocked
- `RUN_INTEGRATION=1` database tests — no Postgres
