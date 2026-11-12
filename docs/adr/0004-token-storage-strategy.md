# ADR 0004: Hashed Token Storage

## Status

Accepted

## Context

Session tokens, email verification tokens, and password reset tokens all
pose a risk: if the database is breached, attackers could use active tokens
to access accounts.

## Decision

We store only SHA-256 hashes of all tokens. The raw token is sent to the
user (via email or HTTP response) exactly once and never persisted.

Implementation in `@partspeddle/auth/tokens.ts`:

- `generateToken()` returns `{ raw, hash }` — store the hash
- `hashToken()` — one-way SHA-256 (fast, appropriate for high-entropy tokens)
- `compareTokens()` — timing-safe comparison

## Consequences

### Positive

- Database breach does not expose active sessions
- No need for encryption-at-rest to protect tokens
- Follows OWASP guidance

### Negative

- Cannot show user their active tokens (which is desired behavior anyway)
- Must regenerate tokens if hash algorithm changes (mitigated by versioning)

## Why SHA-256 (not Argon2)?

Tokens are high-entropy (256 bits of randomness). Unlike passwords, they
don't need expensive hashing. SHA-256 is fast and sufficient against
preimage attacks for high-entropy inputs.
