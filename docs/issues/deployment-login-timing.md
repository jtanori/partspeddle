## Summary

#20 measures login timing in-process: `AuthService.login` driven directly
through a repository double, with the per-write latency as a parameter. That
answers "are the two rejected-login paths distinguishable by the service's own
work" and nothing else.

It cannot answer what an attacker sees: network round-trip, TLS handshake and
keep-alive, connection-pool contention, cold starts, concurrent load, and the
real database's write latency. Those need a deployed environment. There is no
staging yet, so this is deferred here rather than approximated in #20.

Blocked on: a staging environment.

## What to measure

Same design as #20's harness, so the numbers are comparable:

- unknown email versus registered email with a wrong password;
- interleaved, one pair at a time, n >= 60 pairs after warmup;
- both paths asserted to return the same `INVALID_CREDENTIALS` response;
- fresh or counter-reset users so lockout cannot contaminate the sample;
- report p50, p90, min, max and the ratio median(known)/median(unknown).

The criterion is the ratio, not an absolute millisecond bound. #20 established
why: identical code measured +0.1ms on a quiet host and +11.2ms on a loaded one,
at ratios of 1.003 and 1.061.

## Definition of Done

- [ ] A script that samples a base URL and prints the same table as the
      in-process harness, run by hand.
- [ ] Results pasted in this issue with network RTT reported separately, so
      service time and transport time can be told apart.
- [ ] A second run under light concurrent load (>= 5 in flight), reported
      separately.
- [ ] The in-process and deployed ratios compared, with any gap explained.
- [ ] Explicitly recorded: what was not measured, and on what host.
- [ ] This stays a documented manual run. It must never become a CI gate — a
      network timing assertion is exactly the flaky gate #18 removes.

## Falsifiability

The script must be shown failing when it should: point it at an environment
where the dummy verification in `AuthService.login` is disabled, or at a service
that returns early for unknown emails. A run that cannot be made to fail is a
run that proves nothing.

## Relationship to #18 and #20

Does not block #18. #20's DoD requires this gap to be _recorded_ as not
measured, which it now is. Close this only when a staging environment exists and
the numbers above are posted.

<!-- verify
branch = main
suite = pnpm --filter @partspeddle/auth-service exec tsx scripts/measure-deployed-login-timing.ts --self-test
-->
