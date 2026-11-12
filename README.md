# PartsPeddle

Peer-to-peer marketplace for used OEM auto parts, connecting Mexican junkyards with US and Canadian buyers.

## Architecture

- **Frontend**: Next.js 14 (TypeScript + React)
- **API Gateway**: Fastify (TypeScript)
- **Services**: Node.js/TypeScript microservices
- **Engines**: Rust (Axum) high-performance modules
- **Database**: PostgreSQL 16
- **Search**: Typesense (Elasticsearch-compatible)
- **Cache/Queue**: Redis
- **Storage**: S3-compatible (LocalStack local, Cloudflare R2 prod)

## Quick Start

# --- block 2 ---

# Install prerequisites

# - Node.js 20+, pnpm, Rust 1.79+, Docker

# Clone and bootstrap

git clone <repo>
cd partspeddle
make setup

# Start all services

make dev
