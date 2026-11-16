## 🔗 Issue

Refs #18. Implements the requirement in `services/auth-service/tests/bdd/features/login.feature:34` — `the response time should be at least 100ms` — which had been asserted since the feature was written and never implemented in `services/auth-service/src`.

Does not close #18. Its verify block pins `arena/34eab051-partspeddle`, frozen at the #21 merge (`30384fd`) and therefore without this change: the verifier refuses `main` (`– SKIP on main, issue wants arena/34eab051-partspeddle`) and would fail on that frozen branch, where the timing scenario still fails. Repointing the block at `main` changes the issue's contract, so it is left to its author.

## 📐 Independent Plan vs Issue Plan — Alignment Check

| Requirement                                    | How this PR meets it                                                                         |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `>= 100ms` must hold, and must not be loosened | The feature file is untouched. The service now pads every rejection out to 100 ms.           |
| Equalise unknown-address and wrong-password    | Both go through `rejectLogin`, as do the deleted-account and locked-account rejections       |
| Do not change response bodies or status codes  | Same `AuthServiceError` code, message and status — only the time before it is thrown changes |
| Do not slow the success path without cause     | Successes are not padded; see the reasoning below                                            |

## 🧾 Evidence Provenance

| #   | Claim                                                            | Label    | Evidence                                                              |
| --- | ---------------------------------------------------------------- | -------- | --------------------------------------------------------------------- |
| 1   | the BDD timing scenario passes                                   | EXECUTED | `test:bdd` → `18 scenarios (18 passed)`, clean clone                  |
| 2   | it fails without the floor                                       | EXECUTED | floor removed → `expected >= 100ms (timing equalisation), got 33.2ms` |
| 3   | no other gate regressed                                          | EXECUTED | `preflight.sh --full-verify` → 8 passed, 0 failed, 0 known, 2 skipped |
| 4   | types and formatting                                             | EXECUTED | `tsc --noEmit` rc=0, `prettier --check` clean                         |
| 5   | deployed latency, and the throughput cost of 100ms per rejection | NOT RUN  | no staging environment; tracked in #24                                |

## ✅ Definition of Done — Checklist

- [x] The `>= 100ms` assertion passes rather than being deleted or relaxed
- [x] Every rejection path is covered, not just the one the scenario exercises
- [x] Response bodies, status codes and the rate limiter are unchanged
- [x] Negative control observed, not asserted
- [x] What was not measured is stated

## 🧪 Test Evidence

```
with the floor:     18 scenarios (18 passed)   88 steps (88 passed)
without the floor:  18 scenarios (1 failed, 17 passed)
  ✖ And the response time should be at least 100ms
    expected >= 100ms (timing equalisation), got 33.2ms
```

revert -> expected >= 100ms (timing equalisation), got 33.2ms

The change, in `services/auth-service/src/services/auth-service.ts`:

- `LOGIN_REJECTION_FLOOR_MS = 100`, next to the other TTLs.
- `login()` records `performance.now()` on entry.
- `rejectLogin()` waits out whatever remains of the floor, then throws. It covers the unknown-address, deleted-account, wrong-password and locked-account rejections.

Why successes are not padded: a successful login already returns tokens, so its duration reveals nothing the response body does not. Padding it would add 100 ms to every login for no security gain. The rejections are the case that needs to be indistinguishable, and all four are.

## 🖥 Manual Verification

On Linux, a rejected login previously completed in ~21 ms (the machine in issue #20's measurement). It now takes ≥100 ms, so the assertion has real headroom instead of depending on how slow the host happens to be. That is the intent of a floor: 96 ms on a loaded machine and 21 ms on an idle one both failed a 100 ms assertion before; both pass now.

## 🚫 Anti-Scope Compliance

One file changed. No schema change, no migration, no dependency, no change to the rate limiter, lockout threshold, registration, refresh or password reset. The feature file and the step definition are untouched — the assertion that was failing is satisfied by the product, not by editing the test.

## 🔒 Security & Observability Checklist

- The floor closes the timing oracle at the response level; #20 closed it at the work level. Either alone is weaker: padding without equal work still leaves the padded duration dependent on machine load, and equal work without padding still lets a fast machine finish under the threshold.
- Cost: every rejection now occupies a worker for up to 100 ms. Under credential stuffing that is a 100 ms floor per attempt, which the rate limiter (100 requests) bounds but does not eliminate. Flagged rather than hidden.
- No new logging; the accepted and rejected durations are not distinguishable in logs because nothing logs durations.

## ⏪ Rollback Verified

Revert the commit. No data migration, no schema, no configuration: the service goes back to throwing immediately, and the BDD timing scenario returns to failing, which is the state before this PR.

## 🔁 Review Rounds

Round 1: self-review. The first version padded only the unknown-address path — which would have made a locked account the fast one, so the padding covered the wrong set. All four rejections now share one helper.

## ℹ️ Advisory Mode Note

CI is blocked by billing (`steps=0`), so every result above is local and reproducible with `./scripts/preflight.sh --full-verify`.
