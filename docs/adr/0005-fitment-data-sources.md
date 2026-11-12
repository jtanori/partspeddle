# ADR 0005: Multi-Source Fitment Data Strategy

## Status

Accepted

## Context

Fitment data (which parts fit which vehicles) is the foundation of the
marketplace. Commercial sources like Hollander Interchange are expensive
and gated. We need a strategy that:

- Launches with usable data on day one
- Improves over time
- Doesn't lock us into a single vendor

## Decision

Layered data strategy:

1. **Foundation (free)**: NHTSA vPIC API for vehicle data
2. **Taxonomy (self-authored)**: Hand-curated part category tree
3. **Commercial (negotiated)**: Add Car-Part or Hollander as budget allows
4. **OEM catalogs (ongoing)**: License or scrape per manufacturer
5. **Self-generated (compounds)**: Every verified seller listing and every
   buyer confirmation adds to our proprietary dataset

All fitment records carry:

- `source` — where the data came from
- `confidence` — 0.0 to 1.0 score
- `verified_at` / `verified_by` — if manually reviewed

## Consequences

### Positive

- Launch is not blocked on Hollander negotiation
- Data quality improves naturally with transactions
- We own our proprietary fitment data (competitive moat)
- Can mix sources — commercial for breadth, self-generated for accuracy

### Negative

- Initial coverage will have gaps
- "Did this part fit?" feedback loop is critical (Sprint 8 priority)
- Confidence-based UI must communicate uncertainty honestly
