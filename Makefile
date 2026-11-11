# --- PartsPeddle Master Control ---
include .env
export

.PHONY: setup dev test build-prod deploy-tijuana

setup:
	pnpm install
	cd packages/db && pnpm prisma generate && pnpm prisma migrate dev
	make search-schema
	make fitment-seed

dev:
	npx turbo dev --parallel

test:
	npx turbo test
	cargo test

# --- Production Build & Deploy ---
build-prod:
	docker compose -f docker-compose.yml -f docker-compose.prod.yml build

deploy-tijuana:
	@echo "🚢 Deploying to Tijuana Region Nodes..."
	# This would trigger your Terraform / CapRover / K8s deploy
	npx turbo build

# --- Search & Fitment Ops ---
search-schema:
	curl -X POST http://localhost:5007/admin/schema
search-reindex:
	curl -X POST http://localhost:5007/admin/reindex

fitment-seed:
	cd engines/fitment-engine && SKIP_NHTSA=1 cargo run --bin import-fitment

# --- Logistics & Escrow Ops ---
# Manual override to release escrow for an order (Admin use only)
release-escrow:
	curl -X POST http://localhost:4005/api/v1/payments/border-scan/$(ORDER_ID)

# --- Security & Maintenance ---
prune-logs:
	rm -rf logs/*.log
	docker system prune -f
