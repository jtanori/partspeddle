# 🏁 PartsPeddle Launch Readiness

## 1. Compliance (USMCA / Customs)

- [ ] HTS 8421.39 (Cats) and 8708.95 (Airbags) verified as blocked in `payment-service`.
- [ ] USMCA Certificate of Origin template ready for Parcel Company drivers.
- [ ] Export Power of Attorney (POA) for Tijuana yards on file.

## 2. Payments (Stripe Connect)

- [ ] Switch `STRIPE_SECRET_KEY` from test to live.
- [ ] Verify Webhook secret is set for payment confirmation.
- [ ] Confirm CLABE payout routing for MXN to Tijuana bank accounts.

## 3. Security

- [ ] Censorship Engine regex tested with: "WhatsApp me at 664-123-4567".
- [ ] Database SSL enabled.
- [ ] Argon2id iterations verified for production load.

## 4. Search & Fitment

- [ ] Full NHTSA Import complete (`make fitment-import`).
- [ ] Search A/B Variant 'B' (Tijuana Boost) enabled for 50% of traffic.
