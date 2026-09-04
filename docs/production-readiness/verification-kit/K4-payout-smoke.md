# K4 — Payout (Redemption) Smoke Test (B8)

Paystack **test mode**, staging, transfers enabled on the test account.
Requires K3 green (the test account has a real PP balance) and a KYC row.

## Setup
```bash
supabase functions deploy paystack-payout-transfer paystack-payout-status
psql "$STAGING_DB_URL" <<SQL
select public.set_platform_flag('pp_redemption_enabled', true);
select public.set_platform_flag('payout_processing_enabled', true);
-- stand in for the (not-yet-built) KYC vendor: mark the test account verified
insert into public.kyc_status (user_id, state, age_verified, bank_verified)
values ('<test-uid>', 'verified', true, true)
on conflict (user_id) do update set state='verified', age_verified=true, bank_verified=true;
SQL
```

## Scenarios & expected

| # | Scenario | Steps | Expected |
|---|---|---|---|
| 1 | Request | `select request_payout(500, '<bank_code>', '1234')` | `payout_requests.state='validation_pending'`; `withdrawal_reserve` txn: `user_available` −500, `user_pending` +500 |
| 2 | Approve | `select approve_payout('<id>')` (as admin) | `state='approved'` |
| 3 | Provider initiation | POST `paystack-payout-transfer {payout_id}` (service/cron auth) | recipient created; `mark_payout_processing`: `user_pending` −500, `payout_pending` +500; `state='processing'`; `provider_transfer` set; Paystack `/transfer` accepted |
| 4 | Success webhook | Paystack `transfer.success` | `complete_payout`: `payout_pending` −500, `external_clearing` +500; `state='paid'` |
| 5 | Duplicate webhook | resend `transfer.success` ×5 | `state` stays `paid`; **1** `withdrawal_completed` txn; balances unchanged after the 1st |
| 6 | Failed transfer | new payout → approve → transfer → Paystack `transfer.failed` | `fail_payout`: `payout_pending` −500, `user_available` +500 **once**; `state='failed'` |
| 7 | Reversed transfer | `transfer.reversed` on a `paid` payout | `state='reversed'`; funds returned once (`withdrawal_failed` keyed uniquely) |
| 8 | Timeout / lost webhook | initiate transfer, drop the webhook; run `paystack-payout-status {transfer_code}` | reconcile queries `/transfer/verify` and drives to `paid` or `failed` correctly |
| 9 | Illegal transition | `update payout_requests set state='paid' where state='requested'` | rejected by `trg_payout_state_guard` (`0A000`) |
| 10 | Double request | call `request_payout` again immediately | 2nd blocked by daily request-count cap OR insufficient balance (first reserve already took it) |
| 11 | Amount tamper after reserve | `update payout_requests set pp_amount=99999 where id='<id>'` | rejected ("pp_amount is frozen after request") |

## PASS criteria
- Scenarios 1–11 reach the expected state.
- Global: for the test user, `user_available + user_pending` never exceeds their K3 credited total; `payout_pending` returns to 0; every ledger txn nets 0.
- Money reserved exactly once, returned exactly once on failure (scenarios 6/7).
- `paystack-payout-transfer` never marks `paid` from its own HTTP response (only the webhook / K4-8 reconcile does).

## On success
- `blockers.json` B8 → `verified`.
