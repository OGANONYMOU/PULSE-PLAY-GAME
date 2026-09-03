# Tournament Settlement Dispute

A result / prize allocation is contested **after** `settle_tournament` ran and
prizes were credited.

## Ground rules
- `settle_tournament` only runs when `financial_state = 'settlement_pending'`,
  the dispute window has closed, and no dispute is `open`. So a post-settlement
  dispute means either the window was too short, a dispute was filed late, or
  the standings were wrong.
- Ledger rows are immutable. Everything below is **compensating transactions**.

## Steps

1. Freeze: `select public.set_platform_flag('paid_registration_enabled', false);`
   for that game if fraud is suspected across events. Ban implicated accounts.
2. Establish the correct standings with the organizer + evidence
   (`dispute_evidence`, `match_reports`).
3. Compute the delta between what was paid and what should have been paid:
   ```sql
   select t.metadata->'payouts' as paid
   from public.ledger_transactions t
   where t.reference = 'tournament:'||:tid||':settle';
   ```
4. For each affected user, post an `admin_adjustment`:
   - over-paid winner: debit `user_available`, credit `admin_adjustment`,
     `metadata = {reason, tournament, dispute_id}`.
   - under-paid / rightful winner: credit `user_available`, debit
     `admin_adjustment`.
   Net of all adjustments for the event must be zero.
5. If an over-paid user already redeemed the funds: pursue recovery
   (support contact, ban, negative balance carried until repaid — allowed only
   via `admin_adjustment`, and flagged on the account). Document the write-off if
   unrecoverable (loss to `platform_revenue`).
6. Extend `result_dispute_window` for that organizer / game if the window was
   the root cause.
7. Postmortem: why did a bad result reach settlement.
