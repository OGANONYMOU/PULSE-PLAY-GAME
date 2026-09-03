# Edge Functions

All money-movement happens here or in `SECURITY DEFINER` RPCs — never in the
browser. These functions run with the **service role** and must never return a
secret to the client.

| Function | Auth | Purpose |
|---|---|---|
| `paystack-purchase-init` | user JWT | Create a pending purchase, post the `purchase_pending` ledger txn, return the Paystack `authorization_url`. |
| `paystack-verify` | user JWT / internal | Re-verify a transaction against Paystack's API (amount + status). Grants nothing. |
| `paystack-webhook` | **none** — HMAC-SHA512 of raw body | Authoritative completion signal for purchases and payout transfers. Replay-safe via `payment_events` + idempotent RPCs. |
| `payout-transfer` *(TODO Phase 4)* | internal / cron | For an `approved` payout: create Paystack transfer recipient, initiate transfer, call `mark_payout_processing()`. |
| `reconcile` *(TODO Phase 8)* | cron | Walk `payments` / `payout_requests` stuck in non-terminal states, verify against Paystack, drive them forward. |

## Required secrets (`supabase secrets set ...`)

```
PAYSTACK_SECRET_KEY=sk_live_xxx          # NEVER in the client bundle / .env
SUPABASE_URL=...                         # provided automatically in prod
SUPABASE_SERVICE_ROLE_KEY=...            # provided automatically in prod
SUPABASE_ANON_KEY=...
APP_ORIGIN=https://<canonical-domain>    # for CORS + callback_url
```

## Local dev

```
supabase functions serve --env-file supabase/functions/.env.local
```

`supabase/functions/.env.local` is gitignored. Use Paystack **test** keys.
Point the Paystack test-dashboard webhook at your tunnelled
`http://localhost:54321/functions/v1/paystack-webhook`.

## Deploy

```
supabase functions deploy paystack-purchase-init
supabase functions deploy paystack-verify
supabase functions deploy paystack-webhook --no-verify-jwt   # webhook is unauthenticated by design
```

## Security checklist before enabling `real_money_enabled`

- [ ] `PAYSTACK_SECRET_KEY` set as a secret, absent from `.env*` and the bundle
- [ ] webhook signature verification tested with a bad signature (must 401 + record `signature_valid=false`)
- [ ] duplicate webhook delivery tested (must be a no-op)
- [ ] amount-mismatch tested (`paystack-verify` must return `ok:false`)
- [ ] `payments` / `payout_requests` reconciliation job scheduled
- [ ] alerting wired for `signature_valid=false`, amount mismatch, stuck payouts
- [ ] KYC + compliance sign-off recorded in `docs/production-readiness/decision-log.md`
