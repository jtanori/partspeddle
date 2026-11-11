# ADR 0001: Polyglot Architecture (TypeScript + Rust)

## Status

Accepted

## Context

PartsPeddle requires both rapid iteration on business features (CRUD, UI,
integrations) AND high-performance modules for compute-heavy work (fitment
lookups, chat censorship, shipping calculations, image processing).

## Decision

We will use TypeScript for application services and frontend, and Rust for
performance-critical engine modules. Services communicate via HTTP (JSON).

## Consequences

### Positive

- TS gives us fast iteration and large ecosystem for Stripe, OAuth, UI
- Rust gives us 10-100x performance on hot paths
- Clear separation of concerns
- Each language used for what it's best at

### Negative

- Two toolchains to maintain
- Developers need polyglot comfort
- Slightly more complex CI
- Debugging cross-service calls requires distributed tracing

### Mitigations

- Shared OpenAPI contracts between languages
- Unified logging/tracing (OpenTelemetry)
- Docker Compose for consistent local dev
- Strong typed clients generated from OpenAPI specs
