# K3 — Payment (Purchase) Smoke Test (B9, B13)

Paystack **test mode** on staging. `operating_mode_real_money=true`,
`real_money_enabled=true`, `use_double_entry=true`, `pp_purchase_enabled=true`
for an internal test account only.

## Setup
```bash
supabase secrets set PAYSTACK_SECRET_KEY=sk_test_xxx APP_ORIGIN=https://<staging>
supabase functions deploy paystack-purchase-init paystack-verify
supabase functions deploy paystack-webhook --no-verify-jwt
# Paystack test dashboard → Webhooks → https://<staging>.functions.supabase.co/paystack-webhook
psql "$STAGING_DB_URL" -c "select public.set_ops_config('functions_base_url','https://<ref>.functions.supabase.co');"
psql "$STAGING_DB_URL" -c "select public.set_ops_config('cron_bearer','$(openssl rand -hex 24)');"
```

## Scenarios & expected end state

| # | Scenario | Steps | Expected |
|---|---|---|---|
| 1 | Normal | init(₦1,000) → pay with a Paystack **test card** → webhook | `payments.status='completed'`; one `purchase_pending` + one `purchase_completed` ledger txn; `user_available` +100 PP; `user_pending` back to 0 |
| 2 | Replay | POST the same valid `charge.success` payload **5×** | `payment_events` has **1** row for that event id; `user_available` unchanged after the 1st; responses `{duplicate event ignored}` |
| 3 | Webhook + manual verify concurrently | fire webhook and `POST /paystack-verify` at the same instant | exactly one `purchase_completed`; balance +100 once |
| 4 | Out-of-order (verify before webhook) | call `/paystack-verify` first, then webhook | no credit until the webhook arrives; then exactly one |
| 5 | Amount tamper | intercept the browser call, change `amount_kobo` to 100000 | `create_pending_purchase` computes PP from the (validated) amount; Paystack charges what it charges; `paystack-verify` compares `data.amount == payments.amount_kobo` → mismatch → `ok:false` → **no credit** |
| 6 | Bad signature | POST a `charge.success` with a wrong `x-paystack-signature` (×20) | HTTP 401; **0** `payment_events` rows added; `webhook_rejections` for `invalid_signature` count += 20; no balance change |
| 7 | Unknown reference | valid signature, `data.reference` = random | recorded in `payment_events`; `complete_purchase` raises "unknown reference"; no credit; event `processed_at` stays null |
| 8 | Failed / abandoned | start init, then trigger `charge.failed` (or let it expire) | `payments.status='failed'`; `purchase_failed` txn reverses the pending hold; `user_available` unchanged |
| 9 | Provider timeout on init | block egress to Paystack during init | `paystack-purchase-init` catches → `fail_purchase` → 502; `payments.status='failed'`; no dangling `user_pending` |

## PASS criteria
- Scenarios 1–9 all reach the "Expected" state.
- After all scenarios: `select coalesce(sum(case when direction='debit' then amount_minor else -amount_minor end),0) from ledger_entries` grouped by `transaction_id` → every group **0**.
- `webhook_rejections` shows the scenario-6 count; the `notify_ops` burst alert fired at 10.
- No secret string (`sk_test_`, service key) appears in any function log.

## On success
- `blockers.json` B9 → `verified`, B13 → `verified`.
