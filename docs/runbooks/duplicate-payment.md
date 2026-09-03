# Duplicate Payment

## Case A — user charged twice by Paystack, credited once

Two Paystack transactions, distinct `reference`s, same card/session.

1. Confirm on Paystack: two successful charges.
2. Our side: `select * from public.payments where user_id = :uid order by created_at desc;`
   — expect two `completed` rows (or one `completed`, one `pending`/`abandoned`).
3. If both credited PP: this is the user's intent only if they meant to buy
   twice. If not, refund one **on Paystack** (Dashboard → Transactions → Refund)
   and reverse the PP with a compensating `admin_adjustment`
   (debit `user_available`, credit `admin_adjustment`, `metadata.reason`).
4. If one is still `pending`/`abandoned`: `fail_purchase(ref)` — reverses the
   hold, no PP change.

## Case B — one charge, credited twice

Should be impossible: `complete_purchase` is idempotent on
`purchase_completed:<reference>` and `payment_events` dedupes on
`provider_event_id`. If it happened:

1. **SEV1** — a code path bypassed idempotency. `emergency-economy-shutdown.md`.
2. `select * from public.ledger_transactions where reference = 'purchase:'||:ref;`
   — expect exactly one `purchase_completed`. If two, find the second caller.
3. Reverse the extra credit with a compensating `admin_adjustment`.
4. Add/repair the idempotency guard; pgTAP test.

## Case C — user disputes a charge they made (chargeback)

Paystack `charge.dispute` webhook (not yet handled — Phase 4 follow-up).
Interim: on chargeback notice, freeze the account
(`is_banned = true` pending review), and if PP was spent, the loss sits in
`platform_revenue`; record it.
