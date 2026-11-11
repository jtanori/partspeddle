# ADR 0003: Argon2id for Password Hashing

## Status

Accepted

## Context

Password hashing must be:

- Resistant to GPU/ASIC attacks
- Tunable in CPU/memory cost
- Based on current cryptographic consensus (2024)

Alternatives considered: bcrypt, scrypt, PBKDF2.

## Decision

Argon2id via `@node-rs/argon2` (native bindings for performance).

Parameters (OWASP 2024 recommendations):

- Memory: 19 MiB
- Iterations: 2
- Parallelism: 1
- Output length: 32 bytes

## Consequences

### Positive

- Winner of Password Hashing Competition (2015)
- Memory-hard — resistant to parallel attacks
- Salting is automatic
- Native bindings mean ~500ms hash on modern CPU

### Negative

- Requires native dependency (handled by @node-rs)
- Higher resource usage than bcrypt (by design)
