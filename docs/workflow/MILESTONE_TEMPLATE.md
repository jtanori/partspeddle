# Milestone Spec: Sprint <N> — <Theme>

## Objective

One sentence describing the user/business capability delivered by this milestone.

## Success Metrics

Quantitative:

- p95 latency, throughput, error rate.
- Number of seeded records.
- Import time for 10k rows.
- Test pass rate.

Qualitative:

- A Tijuana yard can complete a workflow end-to-end.
- A buyer can search EN/ES and understand fitment.
- Ops can inspect border/escrow state without manual DB digging.

## Scope

### In Scope

- Issue #N — title
- Issue #M — title

### Out of Scope

- Feature X — reason.
- Region Y — deferred to later rollout.
- French i18n — deferred until EN/ES parity is verified.

## Dependency Graph

Use a text graph. Example:

```text
#1 infra
 ├─> #3 NHTSA ingestion ─┐
 └─> #4 listing schema ───┼─> #6 CSV import ─> #7 search
                          └─> #8 payments
```

## Required Requisites

- Database migrations.
- Seed data.
- Stripe test keys or mocked gateway.
- NHTSA API/network access.
- S3/LocalStack bucket setup.
- Typesense schema.
- censor-engine reachable.
- Feature flags.

## Issue Readiness Gate

Every issue in this milestone must have:

- Goals.
- Feature List.
- Constraints.
- Dependencies.
- Evidence.
- Planned Changes.
- Definition of Done.
- Testing Requirements.
- What NOT to Do.
- Rollback Plan.

## Risks

| Risk                     | Likelihood | Impact | Mitigation                                                |
| ------------------------ | ---------- | ------ | --------------------------------------------------------- |
| NHTSA rate limits        | Medium     | High   | Cache responses; backoff; retry idempotently              |
| Prisma/SQLx schema drift | High       | High   | CI schema validation; generated clients; migration review |
| Agent ships helpers only | Medium     | High   | PR Pass 2 end-to-end wiring check                         |

## Exit Criteria

- [ ] All in-scope issues are `status:verified`.
- [ ] Success metrics measured.
- [ ] Manual demo recorded or documented.
- [ ] `pnpm install`, `pnpm dev`, and `pnpm test` pass from a clean checkout.
- [ ] Runbook updated.
- [ ] Launch checklist updated.
- [ ] Retrospective notes added.

## Non-Goals / Anti-Scope

- Do not merge milestone with bulk PR lacking per-issue evidence.
- Do not mark issues done because pure helper tests pass.
- Do not skip security, authz, or prohibited-item checks.
- Do not change rollout order without owner approval.
