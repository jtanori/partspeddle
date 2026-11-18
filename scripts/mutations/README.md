# Mutations

A test that cannot fail is not evidence (`docs/LESSONS.md` L-0003). Each patch here
breaks the production code on purpose, so the suite can be shown to notice. They are
never applied on a branch that is going to be merged.

The whole sequence — the baseline suite plus every mutant, each reverted — is one command, and
it refuses to read a mutant against an already-red suite:

```
./scripts/verify-run.sh
```

To run one by hand, from the repository root:

```
PATCH=scripts/mutations/m1-sequential-writes.patch
git apply "$PATCH"
RUN_INTEGRATION=1 pnpm --filter @partspeddle/auth-service test
git checkout -- services/auth-service/src/services/prisma-repository.ts
```

One patch at a time: all three edit the same method, so a second one will not apply
on top of the first. `git apply --check "$PATCH"` before you start tells you the tree
is the one the patch was cut from.

Each section states the assertion that must go red. A count of failures is only
written down once a run has produced it — until then the section says `NOT RUN`,
because a predicted red is `DERIVED` and not evidence (`AGENTS.md` rule 11).

## M1 — sequential writes instead of a transaction

Replaces the `$transaction` callback in `PrismaAuthRepository.updateBuyerProfile` with
two sequential `await`s.

Expected: `keeps the language when the profile disappears mid-write` fails with
`expected 'ES' to be 'EN'`. The method still returns `null`, so the 404 path looks
right and only the language assertion catches the half-write — which is why that
assertion exists.

Status: `EXECUTED` — 4 passed, 1 failed, `expected 'ES' to be 'EN'`.

If M1 leaves the suite green, the transaction claim in #23 is unproven and the test
is not testing it.

## M2 — the `P2025` catch dropped

Deletes `if ((error as { code?: string }).code === 'P2025') return null;` from the
catch block, leaving the comment that explains why it was there. The deleted row now
surfaces as whatever Prisma throws.

`P2025` was asserted, never observed, until the integration suite ran it
(`tests/integration/profile.test.ts`). This mutant asks whether the mapping is tested
or merely present: with the catch gone, a missing row must reach the client as `500`
instead of `404`.

Expected red — the cases that bind to the mapping, not to the write:

- `maps P2025 from the profile write to null`
- `maps P2025 from the user write to null (round 4, finding 1a)`
- `leaves the user untouched when the profile write fails` (it awaits the call)
- `answers 404 when the profile row is already gone`
- `keeps the language when the profile disappears mid-write`

Status: `NOT RUN` — the environment that cut the patch has no Docker and no
`node_modules`, so this list is a prediction. It becomes evidence when someone runs
it and replaces this line with the real count.

## M3 — `preferredLang` moved into the profile update

Drops the `user.update` and folds the language into the `buyerProfile.update` payload.
It is the shape a reviewer would write if they believed the language lived on the
profile row, and Prisma rejects it at runtime: `preferredLang` is not an argument of
`buyerProfile.update`.

This is the mutant that makes the split-column claim falsifiable. Note which assertion
does the catching: `returns the updated row and writes the language to the user, not
the profile` stays **green**, because it passes no `preferredLang` and a spread of
`undefined` adds nothing. The transaction assertion is not what notices.

Expected red:

- `writes preferredLang to the user inside the same transaction` — `calls` is
  `['buyerProfile']`, never `['user', 'buyerProfile']`
- `maps P2025 from the user write to null (round 4, finding 1a)` — with no user write,
  the missing user raises nothing and the call resolves instead of returning `null`
- `writes the language to User and the names to BuyerProfile` — Prisma rejects the
  unknown argument, so the request is a `500`
- `serves the same values from GET /me` and `keeps the language when the profile
disappears mid-write`, for the same reason: the validation error precedes `P2025`

Status: `NOT RUN` — same reason as M2. The prediction is `DERIVED` from the test
bodies plus Prisma's argument validation, not from a run.
