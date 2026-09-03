# Webhook Backlog

## Symptom
`select count(*) from public.payment_events where processed_at is null;` climbing,
or events older than 15 min unprocessed.

## Triage
```sql
select event_type, signature_valid, count(*), min(created_at)
from public.payment_events where processed_at is null group by 1,2;
```

- **`signature_valid = false`** rows: do **not** process. Investigate — wrong
  `PAYSTACK_SECRET_KEY` after a rotation, or a forged request. If a rotation is
  the cause, redeploy functions with the correct secret; genuine events will be
  re-sent by Paystack.
- **`signature_valid = true`, unprocessed**: the handler RPC threw. Check
  function logs for the error (bad reference? RPC disabled by a flag?).

## Drain
The RPCs are idempotent, so replay is safe:
```sql
-- purchases
select p.provider_reference
from public.payment_events e
join public.payments p on p.id = e.payment_id
where e.processed_at is null and e.event_type = 'charge.success';
-- for each: call paystack-verify, then complete_purchase(ref); mark event processed.
```
Prefer running the **`reconcile` cron** (Phase 8) which does exactly this walk.

## Prevent
- Alert at depth ≥ 1 for 15 min (see monitoring.md).
- The `reconcile` job runs every 10 min as a backstop independent of webhooks.
