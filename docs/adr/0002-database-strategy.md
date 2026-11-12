# ADR 0002: PostgreSQL as Primary Datastore

## Status

Accepted

## Context

We need a reliable, scalable database that supports:

- Relational data (users, orders, listings)
- JSON flexibility (part specifications, AI responses)
- Full-text search fallback
- Geospatial queries (yard locations, shipping)

## Decision

PostgreSQL 16 as our primary datastore for all services.
Each service gets logical schema separation but shares the physical cluster
initially. We will split databases per-service if/when load demands it.

Access patterns:

- TypeScript services: Prisma ORM
- Rust engines: SQLx (compile-time checked raw SQL)

## Consequences

### Positive

- Single system to operate
- Transactional consistency where needed
- JSONB for flexible schemas
- Mature tooling (pg_dump, PITR, replication)

### Negative

- Shared database can become a coupling point
- Prisma and SQLx must agree on schema (managed via migration discipline)

### Mitigations

- One team owns migrations per domain
- Schema changes go through PR review
- Integration tests verify schema compatibility
