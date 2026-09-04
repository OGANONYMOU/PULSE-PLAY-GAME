# External Verification Kit

Executable procedures for the moment Supabase + Paystack access exists. Run them
**in order**. Each has numeric PASS criteria — do not proceed on "looked fine".

| Step | File | Needs | Gates |
|---|---|---|---|
| A1 | `A1-missing-schema-inventory.md` | — | (reference) |
| A3 | `A3-baseline-input-contract.md` | prod read-only DB URL, `pg_dump` | replaces the candidate baseline |
| K1 | `K1-database-bootstrap.md` | Docker + `supabase` CLI, scratch project | B1, B2 |
| K2 | `K2-ledger-reconciliation.md` | staging DB restored from prod | B3 |
| F  | `F-ledger-backfill-review.md` | (reference for K2) | B3 |
| K3 | `K3-payment-smoke.md` | Paystack **test** keys | B9, B13 |
| K4 | `K4-payout-smoke.md` | Paystack **test** keys, test bank acct | B8 |
| K5 | `K5-tournament-lifecycle.md` | K1–K4 green | full money lifecycle |
| K6 | `K6-monitoring.md` | Sentry project, alert webhook | B10, B11 |
| K7 | `K7-production-activation.md` | K1–K6 green, compliance sign-off | real-money GO |
| GIJ | `GIJ-financial-code-review.md` | — | (reference) |

`npm run readiness:real-money` consumes `../blockers.json` and will pass only
when every `blocks_real_money` blocker is `verified`.
