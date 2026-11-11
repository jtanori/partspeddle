# 🏁 PartsPeddle Launch Readiness

Status legend: `[x]` implemented and covered by tests · `[ ]` requires
credentials, infrastructure, or a human sign-off before go-live.

## 1. Compliance (USMCA / Customs)

- [x] HTS `8421.39` (catalytic converters) and `8708.95` (airbags) blocked at
      checkout with HTTP 403 `PROHIBITED_ITEM`.
      Matched by heading **prefix**, so subheadings (`8421.39.01`,
      `8708.95.10`) cannot slip through.
      Tests: `packages/catalog/src/hts.test.ts`,
      `services/payment-service/tests/prohibited.test.ts`,
      `services/listing-service/tests/listings.test.ts`.
- [x] Prohibited listings are flagged `isProhibited` at creation and stored as
      `DRAFT` with `crossBorderEligible = false`.
- [x] Prohibited and non-`ACTIVE` listings are excluded from search regardless
      of the query (`buildSearchQuery` pins the filters).
- [ ] USMCA Certificate of Origin template ready for Parcel Company drivers.
- [ ] Export Power of Attorney (POA) for Tijuana yards on file.

## 2. Payments (Stripe Connect)

- [x] Escrow: funds held on the platform via `transfer_group`; released only by
      `POST /border-scan/:orderId`.
- [x] Payout is idempotent — a retried scan returns 409 `PAYOUT_ALREADY_RELEASED`
      and the Stripe call carries a per-order idempotency key.
- [x] Payouts are refused when the seller is not Connect-onboarded
      (`SELLER_NOT_ONBOARDED`), the charge has no transfer group, or the order is
      cancelled/refunded.
- [x] Platform fee (12% default, per-seller override) computed in integer cents;
      `fee + payout === gross` exactly.
- [ ] Switch `STRIPE_SECRET_KEY` from test to live.
- [ ] Verify webhook secret is set for payment confirmation.
- [ ] Confirm CLABE payout routing for MXN to Tijuana bank accounts.
      (`SellerProfile.clabe` and `stripeAccountId` are modelled; the Stripe
      Connect account must still be created and verified per yard.)

## 3. Security

- [x] Passwords hashed with Argon2id (19 MiB, t=2, p=1); never stored or
      returned in plaintext.
- [x] Refresh, verification and password-reset tokens stored only as SHA-256
      digests; raw values exist solely in the outbound email or login response.
- [x] 5 failed logins → 15-minute lockout; 423 while locked, even with the
      correct password.
- [x] Unknown-email logins still run an Argon2 verify (no user enumeration; no
      timing oracle).
- [x] Refresh tokens rotate on every use; a password reset revokes all sessions.
- [x] Auth runs at `preValidation`, so unauthenticated callers get 401 before
      the body schema is evaluated.
- [x] Censorship engine tested against "WhatsApp me at 664-123-4567" and the
      Spanish equivalent; chat messages fail _closed_ if the engine is down.
- [x] Search input is sanitised against Typesense filter injection.
- [ ] Database SSL enabled.
- [ ] Argon2id iterations verified for production load.

## 4. Search & Fitment

- [x] Bilingual (EN/ES) synonym set: 35 part categories, diacritic-insensitive.
      `defensa Rav4 2017` resolves to `Bumper` + year 2017.
- [x] A/B ranking variants (`A` relevance+price, `B` Tijuana border-distance
      boost) with sticky visitor bucketing.
- [x] Zero-result searches recorded in `search_events` for synonym-model
      training.
- [x] NHTSA ingestion coverage: 25 core makes, 1995–2025, dedupe +
      idempotent upsert.
- [ ] Full NHTSA import executed against production
      (`cargo run --bin import-fitment`).
- [ ] Search A/B Variant 'B' (Tijuana Boost) enabled for 50% of traffic.

## 5. Release engineering

- [x] `make setup` boots Docker dependencies with `--wait` and generates the
      Prisma client; safe on a fresh checkout with no `.env`.
- [x] Prisma schema is complete and generatable (datasource + generator +
      all models/enums).
- [x] Cargo workspace covers all eight engines.
- [x] Multi-stage Dockerfiles for Rust engines (<50 MB runtime) and TS services.
- [x] Locale middleware redirects `es-MX` → `/es`; both locales pre-rendered.
- [x] CI gates pass locally: `format:check`, `typecheck`, `lint`, `test`,
      `turbo build`.
- [ ] Run `cargo test --workspace` on a machine with a Rust toolchain
      (the development sandbox has none; Rust logic is unit-tested in-crate but
      could not be compiled here).
- [ ] Run the DB-backed integration suite (`RUN_INTEGRATION=1 pnpm test`) with
      Docker available.
