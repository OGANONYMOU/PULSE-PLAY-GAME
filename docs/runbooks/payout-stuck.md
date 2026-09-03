# Payout Stuck

## Find them

```sql
select id, user_id, state, pp_amount, provider_transfer, updated_at
from public.payout_requests
where state in ('approved','processing')
  and updated_at < now() - interval '6 hours'
order by updated_at;
```

## `state = 'approved'` (never handed to Paystack)

The `payout-transfer` Edge Function / cron didn't run or failed.
- Check function logs for the run.
- Re-drive: call the transfer function for that payout id. It calls
  `mark_payout_processing()` which is idempotent — safe to retry.

## `state = 'processing'` (Paystack has it, no webhook back)

1. Look it up on Paystack: Dashboard → Transfers, or
   `GET /transfer/verify/:reference` (via `paystack-verify`-style call).
2. If Paystack says **success** and we missed the webhook:
   `select public.complete_payout('<transfer_code>', null);` (idempotent).
3. If Paystack says **failed/reversed**:
   `select public.fail_payout('<transfer_code>', 'reconciled: <reason>');`
   → funds return to `user_available` exactly once.
4. If Paystack says **pending/otp** > 24h: contact Paystack support; keep the
   payout in `processing`; do **not** manually complete it.

## Never

- Never `UPDATE payout_requests SET state='paid'` by hand — that skips the
  ledger movement and creates an escrow/clearing imbalance. Always go through
  the RPC.
