# --- PartsPeddle Master Control ---
#
# `-include` (not `include`): a fresh checkout has no .env yet, and a hard
# include makes make abort with "No such file or directory" before `setup` ever
# runs. Setup generates .env from .env.example on first use.
#
# NOTE: on the very first run `.env` does not exist yet, so this include is a
# no-op and the variables below stay EMPTY for that whole invocation. Recipes
# must therefore load .env themselves (see LOAD_ENV) rather than rely on it.
-include .env
export

# Source .env at recipe time, so a .env created *during* this run is still
# picked up. Without this, a fresh `make setup` runs `prisma generate` with an
# empty DATABASE_URL and dies with "Environment variable not found".
LOAD_ENV = set -a; [ -f .env ] && . ./.env; set +a

# Local backing services `make setup` boots (matches docker-compose.yml).
DEPENDENCY_SERVICES := postgres redis typesense s3

.PHONY: help setup env deps-up deps-down deps-wait dev test build-prod deploy-tijuana \
        search-schema search-reindex fitment-import fitment-seed release-escrow prune-logs clean \
        schema-check check env-sync

help:
	@echo "PartsPeddle — common targets"
	@echo "  make setup     install JS deps, generate Prisma client, boot docker deps"
	@echo "  make dev       run every app/service/engine with turbo"
	@echo "  make test      run turbo tests + cargo tests"
	@echo "  make deps-up   boot postgres/redis/typesense/s3 and wait for health"
	@echo "  make deps-down stop the docker dependency stack"
	@echo "  make schema-check validate schema.prisma offline (no DB, no engine)"
	@echo "  make env-sync   add newly-introduced .env.example keys to your .env"
	@echo "  make check      run schema+format+typecheck+lint+test, reporting ALL failures"

# ─── Bootstrap ────────────────────────────────────────
env:
	@test -f .env || (cp .env.example .env && echo "✨ Created .env from .env.example")

# Add keys that exist in .env.example but not in your .env, WITHOUT touching
# existing values. `.env` is never overwritten, so local secrets survive. Run
# this after pulling a commit that introduces a new variable.
env-sync:
	@test -f .env && ./.scripts/env-sync.sh || echo "no .env yet — run 'make setup' first"

deps-up: env
	@# --wait implies -d, so a single call is enough. Waiting on a subset
	@# would let `setup` proceed while typesense/s3 were still starting.
	docker compose up -d --wait $(DEPENDENCY_SERVICES)

deps-down:
	docker compose down

# Offline schema validation — no Prisma engine download, no database needed.
schema-check:
	@node scripts/validate-schema.mjs
	@node scripts/check-fitment-parity.mjs

setup: env deps-up
	corepack enable
	pnpm install
	@# Validate the schema before Prisma touches the network: this catches
	@# P1012 errors instantly and locally instead of after an engine download.
	@node scripts/validate-schema.mjs
	@$(LOAD_ENV); cd packages/db && pnpm prisma generate
	@$(LOAD_ENV); cd packages/db && pnpm prisma migrate dev --name init --skip-seed
	@echo "✅ Setup complete — run 'make dev' to start the stack"
	@echo "   Fitment + search data are optional; see 'make fitment-import'."

# ─── Development ──────────────────────────────────────
dev:
	npx turbo dev --parallel

# `typecheck` is meaningless without a generated Prisma client: when
# `.prisma/client` is absent, `@prisma/client` exports nothing and every model
# access degrades to an untyped surface — so the checker passes while
# `include:`/`data:` objects silently disagree with schema.prisma. Generate
# first, and say so plainly if it cannot run (it needs the engine download).
db-generate:
	@pnpm --filter @partspeddle/db generate \
		|| { echo "✖ prisma generate failed — typecheck needs a generated client"; \
		     echo "  (offline? the engine download is blocked without network)"; exit 1; }

# Everything that can be checked locally without a database. Runs every gate
# even if an earlier one fails, so a single invocation reports ALL problems
# rather than stopping at the first.
check: db-generate
	@fail=0; \
	echo "── schema ─────────────────────────────────────"; \
	node scripts/validate-schema.mjs || fail=1; \
	node scripts/check-fitment-parity.mjs || fail=1; \
	echo "── format ─────────────────────────────────────"; \
	pnpm format:check || fail=1; \
	echo "── typecheck ──────────────────────────────────"; \
	npx turbo typecheck --continue || fail=1; \
	echo "── lint ───────────────────────────────────────"; \
	npx turbo lint --continue || fail=1; \
	echo "── test ───────────────────────────────────────"; \
	npx turbo test --continue || fail=1; \
	echo "───────────────────────────────────────────────"; \
	if [ $$fail -eq 0 ]; then echo "✅ all local checks passed"; \
	else echo "❌ some checks failed (see above)"; exit 1; fi

test:
	npx turbo test
	cargo test

# ─── Production Build & Deploy ────────────────────────
build-prod:
	docker compose -f docker-compose.yml -f docker-compose.prod.yml build

deploy-tijuana:
	@echo "🚢 Deploying to Tijuana Region Nodes..."
	# This would trigger your Terraform / CapRover / K8s deploy
	npx turbo build

# ─── Search & Fitment Ops ─────────────────────────────
# NOTE: search-indexer currently exposes only /health — these endpoints are
# not implemented yet, so the targets report that instead of 404-ing.
search-schema:
	@echo "⚠️  /admin/schema not implemented on search-indexer (port 5007)"

search-reindex:
	@echo "⚠️  /admin/reindex not implemented on search-indexer (port 5007)"

# Pull vehicle makes/models/years from NHTSA into Postgres.
# Network-bound and slow (several minutes), so it is NOT part of `make setup`.
fitment-import:
	cd engines/fitment-engine && cargo run --bin import-fitment

# ─── Logistics & Escrow Ops ───────────────────────────
# Manual override to release escrow for an order (Admin use only)
release-escrow:
	curl -X POST http://localhost:4005/api/v1/payments/border-scan/$(ORDER_ID)

# ─── Security & Maintenance ───────────────────────────
prune-logs:
	rm -rf logs/*.log
	docker system prune -f

clean:
	rm -rf node_modules .turbo **/dist **/.next
