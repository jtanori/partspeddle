# Mutations

A test that cannot fail is not evidence (`docs/LESSONS.md` L-0003). Each patch here
breaks the production code on purpose, so the suite can be shown to notice. They are
never applied on a branch that is going to be merged.

Run one like this, from the repository root:

```
git apply scripts/mutations/m1-sequential-writes.patch
RUN_INTEGRATION=1 pnpm --filter @partspeddle/auth-service test
git checkout -- services/auth-service/src/services/prisma-repository.ts
```

## M1 — sequential writes instead of a transaction

Replaces the `$transaction` callback in `PrismaAuthRepository.updateBuyerProfile` with
two sequential `await`s.

Expected: `keeps the language when the profile disappears mid-write` fails with
`expected 'ES' to be 'EN'`. The method still returns `null`, so the 404 path looks
right and only the language assertion catches the half-write — which is why that
assertion exists.

If M1 leaves the suite green, the transaction claim in #23 is unproven and the test
is not testing it.
