# Running PartsPeddle Locally

Verified against branch `arena/6636c42a-partspeddle` at `a0d01c1`.
Where I could not verify something in this sandbox (no Docker, no Rust toolchain),
I say so instead of guessing.

---

## 0. Prerequisites

| Tool                | Version    | Check                                 |
| ------------------- | ---------- | ------------------------------------- |
| Node.js             | 20+        | `node -v`                             |
| pnpm                | 9.15.0     | `corepack enable pnpm` then `pnpm -v` |
| Docker + Compose v2 | any recent | `docker compose version`              |
| Rust                | 1.99+      | `rustc --version`                     |
| make                | any        | `make -v`                             |

Rust is only needed if you run the engines (`cargo test`, `make fitment-import`).
The TypeScript stack alone does not need it.

---

## 1. Get the branch

You already have the repo, so from your checkout:

```bash
git fetch origin
git checkout arena/6636c42a-partspeddle
git pull
```

If you were on a different local branch, `git status` first — make sure you have
no uncommitted work before switching.

Confirm you are at the right commit:

```bash
git log --oneline -1     # expect a0d01c1 (or newer)
```

---

## 2. Bootstrap

```bash
make setup
```

This runs, in order:

1. `cp .env.example .env` (only if `.env` is missing — it is gitignored)
2. `docker compose up -d --wait postgres redis typesense s3`
3. `corepack enable && pnpm install`
4. `pnpm prisma generate`
5. `pnpm prisma migrate dev --name init --skip-seed`

**First run takes a while.** Docker pulls four images (~400 MB), and
`pnpm install` compiles `@node-rs/argon2` and Prisma's engines natively.

> **If `make setup` fails, check your commit first.** Three separate bugs made
> the bootstrap path unusable before `7e746e4`:
>
> - `a0d01c1` — setup called `cargo run --bin seed-taxonomy`, a binary that was
>   never written, and two search targets curled endpoints the search-indexer
>   does not serve.
> - `7e746e4` — `.env` was empty on a first run (make had already parsed it
>   before creating it), and no service loaded `.env` at all, so `prisma`
>   failed with "Environment variable not found: DATABASE_URL" and
>   payment-service threw on `new Stripe(undefined)`.
>
> `make -n setup` prints what would run; if it does not mention `s3` or the
> `set -a; . ./.env` prelude, you are on an old commit.

---

## 2b. After pulling new commits

`.env` is created once and never overwritten, so variables added to
`.env.example` after your first setup **will not appear** in your `.env`.
That is silent and confusing — for example `BORDER_SCANNER_SECRET` was added
later, and without it `POST /border-scan/:orderId` returns 503 by design
(it fails closed rather than paying out unauthenticated).

After any pull:

```bash
git pull
make env-sync     # appends only the keys your .env is missing
make check        # schema + format + typecheck + lint + test
```

`make env-sync` never modifies or reorders existing values, and is safe to run
repeatedly.

If a pull changed `package.json` or `pnpm-lock.yaml`, also run `pnpm install`.
If it added a Prisma migration, run `pnpm prisma migrate dev` from
`packages/db`.

---

## 3. Run it

```bash
make dev
```

`turbo dev --parallel` starts everything that has a `dev` script:

| Package                        | Port |
| ------------------------------ | ---- |
| `@partspeddle/web` (Next.js)   | 3000 |
| `@partspeddle/api-gateway`     | 4000 |
| `@partspeddle/auth-service`    | 4001 |
| `@partspeddle/user-service`    | 4002 |
| `@partspeddle/listing-service` | 4003 |
| `@partspeddle/order-service`   | 4004 |
| `@partspeddle/payment-service` | 4005 |
| `@partspeddle/chat-service`    | 4006 |
| `@partspeddle/dispute-service` | 4007 |

Then open **http://localhost:3000** — you should land on `/en`, and a browser
sending `es-MX` gets redirected to `/es`.

### The Rust engines are NOT started by `make dev`

There is no `dev` script for them. `make dev` only launches Node processes.
The eight engines on ports 5001–5008 need a separate terminal each, e.g.:

```bash
cargo run --bin censor-engine
```

Anything that calls an engine will fail until that engine is up — most visibly
chat, which **fails closed** by design when censor-engine is unreachable.

---

## 4. Verify

```bash
make test          # turbo tests + cargo test
```

`cargo test` requires the Rust toolchain. If you do not have it, run the
TypeScript half only:

```bash
npx turbo test --continue     # 16 tasks, 374 tests
npx turbo typecheck --continue # 18 tasks
npx turbo lint --continue      # 7 tasks
```

All four are green as of `a0d01c1` in this sandbox.

---

## 5. If something breaks

**`pnpm: command not found`** — `corepack enable pnpm`

**`make setup` stops at Prisma** — Prisma downloads engine binaries on first
run. If you are behind a proxy or offline it will fail; `PRISMA_ENGINES_MIRROR`
lets you point at a local mirror.

**Port already in use** — `docker compose down` then retry, or
`lsof -i :3000` to find the holder.

**`docker compose up` hangs on `--wait`** — a healthcheck is failing. Check with
`docker compose ps` and `docker compose logs postgres`.

**Typesense won't start** — it needs `TYPESENSE_API_KEY`, which `.env.example`
sets to `xyz-change-me`. That is fine locally.

**`prisma` says "Environment variable not found: DATABASE_URL"** — the Makefile
now sources `.env` inside the recipe (a first run creates `.env` _after_ make has
already parsed it). If you see this on an older commit, pull again.

---

## 6. Known gaps

These are real and will bite when you get to them:

- ~~**Prisma has no migrations yet.**~~ Migrations are committed. `make setup`
  still runs `migrate dev` for new changes, but `prisma migrate deploy` against
  `packages/db/prisma/migrations/` is now what builds a database — including the
  throwaway one the integration tests start. If your clone has a stale
  `.git/info/exclude` entry for that directory, remove it: it is why the
  migrations were missing in the first place.
- **`packages/db/prisma/seed.ts` is a stub.** It logs and does nothing. No
  fixture data is loaded, so listings/users tables start empty.
- **`search-indexer` only serves `/health`.** There is no `/admin/schema` or
  `/admin/reindex`; the Makefile targets now tell you that rather than 404.
- **The Rust code has never been compiled.** No `cargo` in this sandbox, so
  `make test`'s `cargo test` half and every engine binary are untested. Expect
  to fix some compiler errors on first build — that is expected, not a
  regression you caused.
- **`fitment-seed` is gone**, replaced by `make fitment-import`, which needs a
  working Rust toolchain and network access to the NHTSA API.
