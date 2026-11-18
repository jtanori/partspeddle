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

Status: `EXECUTED` — `Test Files 2 failed (2) · Tests 4 failed | 11 passed (15)`, 271s.

The failures, as the run named them:

- `maps P2025 from the profile write to null`
- `maps P2025 from the user write to null (round 4, finding 1a)`
- `keeps the language when the profile disappears mid-write` → `PrismaClientKnownRequestError`,
  `code: 'P2025'`, `meta: { modelName: 'BuyerProfile', cause: 'Record to update not found.' }`
- one more in the same block, `DERIVED` rather than named: `leaves the user untouched when
the profile write fails` awaits the call, and the raw `Error: buyer profile row not found`
  it now gets is printed in that block. The runner shows ten lines and the `FAIL` line falls
  past the cut.

**Two corrections to the prediction this replaces.** `answers 404 when the profile row is
already gone` was expected red and stayed **green**, for a reason worth keeping: the service
resolves the profile and answers 404 _before_ it calls the repository, so a row that is
already gone never reaches the write. Only the race path — the row vanishing between the
check and the write — exercises the mapping, which is exactly why that case calls the
repository directly.

The `P2025` claim itself is no longer taken from Prisma's documentation: the serializer
printed `code: 'P2025'` from a real client, with `Record to update not found` in `meta`.

## M3 — `preferredLang` moved into the profile update

Drops the `user.update` and folds the language into the `buyerProfile.update` payload.
It is the shape a reviewer would write if they believed the language lived on the
profile row, and Prisma rejects it at runtime: `preferredLang` is not an argument of
`buyerProfile.update`.

This is the mutant that makes the split-column claim falsifiable. Note which assertion
does the catching: `returns the updated row and writes the language to the user, not
the profile` stays **green**, because it passes no `preferredLang` and a spread of
`undefined` adds nothing. The transaction assertion is not what notices.

Status: `EXECUTED` — `Test Files 2 failed (2) · Tests 5 failed | 10 passed (15)`, 143s.

The failures, as the run named them:

- `writes preferredLang to the user inside the same transaction` → `expected 'EN' to be 'ES'`
- `maps P2025 from the user write to null (round 4, finding 1a)` → `expected { userId:
'user-1', firstName: 'Ana' } to be null`: with no user write, the missing user raises
  nothing and the call succeeds
- `writes the language to User and the names to BuyerProfile` → `expected 500 to be 200`,
  with `PrismaClientValidationError` in the log
- `serves the same values from GET /me` → `expected 'EN' to be 'ES'`

`returns the updated row and writes the language to the user, not the profile` stayed green,
as predicted: it passes no `preferredLang`, a spread of `undefined` adds nothing, and the
assertion about the user write is not the one that notices. That is the point of keeping it
in the file — the suite's transaction assertion is not what makes the split-column claim
falsifiable.
