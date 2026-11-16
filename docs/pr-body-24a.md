## 🔗 Issue

Part of #24 — the half that is not blocked. Its DoD item 1 is _"a script that samples a base URL and prints the same table as the in-process harness, run by hand"_; that needs a base URL, not staging. The measured numbers (items 2–5) still need a deployed environment and stay `NOT RUN` here.

Does not close #24: five of its six DoD items require a host this repository does not have.

## 📐 Independent Plan vs Issue Plan — Alignment Check

| #24 requirement                                          | How this PR meets it                                                                                        |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Samples a base URL, same table as the in-process harness | Same pair design, same min/p50/p90/max columns, same ratio line                                             |
| Network RTT reported separately                          | `/health` sampled on the same connection pool, printed as the transport floor                               |
| Interleaved pairs, n ≥ 60 after warmup                   | `--pairs 60 --warmup-pairs 5` supported; defaults are lower because the service rate limit bounds n per run |
| Second run under load (≥ 5 in flight)                    | `NOT RUN` — needs a host, and it is a manual run by design                                                  |
| Never a CI gate                                          | Nothing imports it, no workflow references it, and it exits 2 rather than failing a build                   |

## 🧾 Evidence Provenance

| #   | Claim                                         | Label    | Evidence                                                                         |
| --- | --------------------------------------------- | -------- | -------------------------------------------------------------------------------- |
| 1   | the script samples and prints the table       | EXECUTED | fake server on :4599 → `n=6`, `ratio 1.051`, `health round trip 33.3ms`          |
| 2   | it detects lockout instead of producing noise | EXECUTED | 423 fake → `INCOMPLETE: account locked (423)`                                    |
| 3   | it detects the rate limit                     | EXECUTED | 429 fake → `INCOMPLETE: rate limited (429) — raise --max-req-per-minute spacing` |
| 4   | it refuses a run that would lock accounts     | EXECUTED | `needs 5 registered accounts, got 1. Lockout cannot be reset over HTTP.`         |
| 5   | it measures a real deployment                 | NOT RUN  | no staging, per #24's own blocking note                                          |

## ✅ Definition of Done — Checklist

- [x] Script exists, takes a base URL, prints the comparable table
- [x] RTT reported separately from the login comparison
- [x] Two limits in the service are handled, named, and reported
- [x] Manual run only; no CI wiring
- [ ] Deployed numbers pasted into #24 — `NOT RUN`

## 🧪 Test Evidence

```
$ node fake-login.mjs &   # 401 after 30ms (unknown) / 32ms (known), 423 after 5 attempts
$ pnpm --filter @partspeddle/auth-service exec tsx scripts/measure-deployed-login-timing.ts \
    --base-url http://127.0.0.1:4599 --known-emails known-a@…,known-b@… --pairs 6 --warmup-pairs 1 --no-pace

  pacing off, 14 requests, ~0.0 min
  2 known address(es), 4 attempts each (locks at 5); 2 needed for n=6

  n=6 pairs, interleaved one pair at a time, one process
  unknown email          min     30.8  p50     32.5  p90     33.0  max     33.0
  known email, wrong pw  min     33.5  p50     34.1  p90     38.7  max     38.7
  median(known) - median(unknown) = +1.6ms   ratio 1.051
  health round trip      33.3ms (transport floor, included in both paths)
  statuses seen 401  codes INVALID_CREDENTIALS
```

revert -> INCOMPLETE: rate limited (429) — raise --max-req-per-minute spacing

Self-test (no deployment, `--self-test`):

```
  ✔ account budget includes warmup  20+2 / 4 = 6
  ✔ the n=60 target needs 17 accounts  60+5 / 4 = 17
  ✔ median is interpolated  median(1..20) = 10.5
  ✔ p90 matches the harness formula  p90(1..20) = 19
  ✔ a clean run produces the sampled pairs  unknown 2, known 2
  ✔ RTT is a median of several samples  n=3
  ✔ lockout aborts the run  account locked (423) on a@example.com
  ✔ rate limit aborts the run  rate limited (429) — raise --max-req-per-minute spacing
  ✔ a path-specific code aborts the run  known path returned code WRONG_PASSWORD on known-a@example.com, expected INVALID_CREDENTIALS
self-test passed
```

Falsifiability of that last check, by mutation: deleting the per-sample `sample.code !== EXPECTED_CODE` block turns it into `✘ a path-specific code aborts the run  no problem reported` and `self-test FAILED`. Round-3 review found the previous version of this check could not fail — two identical fakes were nested, so the outer one never received a request.

`tsc --noEmit` rc=0, `prettier --check` clean.

## 🖥 Manual Verification

Run against a fake HTTP server, not against the auth service: the point of this PR is the plumbing — pacing, pair ordering, statistics, RTT separation, and the two abort conditions — and a fake server lets those be exercised deterministically. Its numbers are meaningless as a timing result and are labelled as such.

## 🚫 Anti-Scope Compliance

Seven files: `scripts/measure-deployed-login-timing.ts` and `scripts/timing-stats.ts` (new), `tsconfig.scripts.json` (new), one line in `package.json` chaining it into `typecheck`, the harness switching to the shared statistics, the doc's verify block, and this body. No service change, no dependency, no lockfile change, no workflow change.

The script lives under `services/auth-service/scripts/` rather than the root `scripts/` because `tsx` is that package's dependency; the plan's `**Files.**` line for 4a still says otherwise and is corrected in #30's round-3 commit.

## 🔒 Security & Observability Checklist

- The script sends a fixed wrong password and only unknown addresses of its own construction; it creates no accounts and reads no data.
- Each attempt writes a `login_attempts` row and an audit entry on the target, which is inherent to hitting the endpoint. A 60-pair run writes 120 of them; a deployment that measures against production should decide where that lands.
- It sets no headers that would bypass the rate limiter, and it reports being rate limited rather than retrying aggressively.

## ⏪ Rollback Verified

Delete the file. Nothing imports it.

## 🔁 Review Rounds

**Round 2** (external review, seven findings, all addressed):

1. **Budget ignored warmup** — `needed` was `ceil(pairs / attempts)` while the loop runs `pairs + warmup` known requests, so a run with exactly the accounts the header asked for aborted at n=19. Now `requiredAccounts(pairs, warmup, attempts)`, used by both the guard and the header, and the self-test pins `20+2 / 4 = 6` and `60+5 / 4 = 17`.
2. **Codes were never compared per path** — one global set could not see a divergence. Now per-path sets, plus a per-sample check that each response is `INVALID_CREDENTIALS`.
3. **Statistics differed from the harness** — this script rounded percentiles and averaged differently, so the two tables were not comparable. Both now import `scripts/timing-stats.ts`; the harness lost its private copies. Pinned by the self-test (`median(1..20) = 10.5`, `p90(1..20) = 19`).
4. **The script was outside `tsc`** — `tsconfig.json` includes only `src/**/*`. Added `tsconfig.scripts.json` and chained it into `typecheck`; both configs now exit 0, and `scripts/bdd-run.ts` is covered for the first time as a side effect.
5. **`--pairs 0` / `abc` produced NaN and exit 0** — arguments are validated as integers with a minimum, and refused with a message.
6. **One `n` for two paths of different length** — the report prints `n=<unknown> unknown / <known> known`.
7. **Doc drift** — `docs/issues/deployment-login-timing.md`'s verify block pointed at `scripts/measure-login-timing.ts`, which never existed. It now runs `--self-test`, which is why that mode exists: the block can pass without a deployment. The plan's path correction is in #30's round-3 commit, not its existing diff.

Also: RTT is now the median of three `GET /health` samples rather than a single `HEAD` — stated in the code, because a single request cannot tell a 2 ms RTT from a scheduling blip, and some proxies answer HEAD on a different path.

**Round 3** (external review, three findings):

1. **The self-test's code check could not fail** — it nested two identical fakes, so the outer server never received a request, and deleting the per-sample assertion left the self-test green. The fake now takes a `knownCode`, the check asserts the abort, and the mutation above is the proof. The `base` fixtures were renamed to `known-a@…` at the same time: the fake discriminates on the address prefix, and with `a@example.com` the divergence could not be produced at all — which is how the first attempt at this fix failed its own test.
2. **Stale anti-scope and exit codes** — "one new script" is seven files, and "exits 2 rather than failing a build" ignored that `--self-test` exits 1. Both corrected; so is the claim that the plan correction was already in #30's diff.
3. **Dead branch removed** — the end-of-run cross-path comparison was unreachable once each sample is checked on the spot.

**Round 1** (self-review) caught two things before running. The service rate limits login to 10/minute (`src/routes/auth.ts` `strictLimit`) and locks an account after 5 failed attempts (`MAX_FAILED_ATTEMPTS`), so an unpaced 60-pair run would have produced a wall of 429s and a locked account instead of a table. Both are now first-class: pacing is on by default at exactly the service's limit, each known address is used at most 4 times, and a run that would exceed its account budget refuses to start.

## ℹ️ Advisory Mode Note

CI runs zero steps (billing). Nothing here is wired into CI, deliberately: #24's own DoD says a network timing assertion must never become a gate. The numbers that matter come from a host with a recorded name and date, pasted into the issue by hand.
