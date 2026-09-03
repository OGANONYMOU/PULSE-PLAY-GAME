# Paystack Outage

## Detect
- `paystack-purchase-init` / `paystack-verify` returning 502s.
- Paystack status page / support channel.
- `payment_events` inflow drops to zero while purchases are being attempted.

## Do
1. **Purchases:** set `pp_purchase_enabled = false` so users get a clean
   "temporarily unavailable" instead of a broken redirect.
   `select public.set_platform_flag('pp_purchase_enabled', false);`
2. **Payouts:** set `payout_processing_enabled = false`. Approved payouts wait
   in `approved` — they are not lost.
3. Leave `real_money_enabled` **on** if only Paystack is down (so free entry and
   settlement of already-funded tournaments continue) — unless settlement pays
   out via transfers you can't complete, in which case pause settlement too.
4. Post a status note in-app (announcement) if the outage is > 30 min.

## Recovery
1. Re-enable `pp_purchase_enabled`, then `payout_processing_enabled`.
2. Run the `reconcile` cron immediately: it re-verifies every `pending` payment
   and every `processing` payout against Paystack and drives them forward.
3. Check `webhook-backlog.md` — Paystack replays missed webhooks; make sure they
   drain.
4. Any purchase that was `pending` > 2h and Paystack has no record of →
   `fail_purchase(ref)`.
