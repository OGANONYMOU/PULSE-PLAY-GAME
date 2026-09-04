# K5 — Full Tournament Money Lifecycle (staging, test mode)

Requires K1–K4 green. Two internal test accounts: **A** (organizer) and **B**, **C** (players).
`operating_mode_real_money=true`, `real_money_enabled=true`, `use_double_entry=true`,
`paid_registration_enabled=true`.

Use tiny amounts. Track balances at every step.

## Scenario (organizer-funded prize, entry fees = platform revenue)

| Step | Action | Expected balances (Δ) |
|---|---|---|
| 0 | A, B, C each buy 1,000 PP (K3 flow) | A/B/C `user_available` = 1000 each; `external_clearing` −3000 |
| 1 | A creates a tournament: `funding_model='organizer'`, `entry_fee=100`, `prize_amount=500`, `platform_fee_bps=1000`, `max_players=4`, `prize_distribution=[{1,7000},{2,3000}]` | row `financial_state='draft'` |
| 2 | `select fund_tournament('<tid>')` (as A) | `organizer_funding`: A `user_available` −550 (500 + 10% fee), `tournament_escrow` +550; `financial_state='funded'` |
| 3 | `advance_tournament_financial_state('<tid>','registration_open')` (service) | — |
| 4 | B joins: `join_tournament('<tid>','B',<uuid>)` | `entry_fee_debit`: B −100, escrow +100 (→ 650) |
| 5 | C joins | C −100, escrow +100 (→ 750) |
| 6 | A tries to join own paid tournament | **rejected** ("organizer cannot enter") |
| 7 | lock + play: `advance…('locked')`; enter results → `leaderboard_entries` (B placement 1, C placement 2); complete matches; wait past `result_dispute_window` (or shorten it on staging); `job_open_settlement_window()` → `financial_state='settlement_pending'` | — |
| 8 | `select settle_tournament('<tid>','<idem>')` (as A or admin) | escrow 750 → fee `floor(750*0.10)=75` to `platform_fee`; pool 675 → B `floor(675*7000/10000)=472`, C `floor(675*3000/10000)=202`; remainder `675-674=1` → `platform_revenue`; escrow → **0**; `financial_state='settled'` |
| 9 | replay `settle_tournament('<tid>','<idem>')` and with a new idem | both no-op ("already settled") |
| 10 | B requests payout of 400 PP (K4 flow) → paid | B `user_available` 472 → 72 via `user_pending` → `payout_pending` → `external_clearing` |

## Reconciliation (must all hold, exact)

```
Σ prizes (472 + 202) + platform_fee (75) + platform_revenue remainder (1) = funded escrow at settlement (750)
every ledger_transactions row: Σdebit = Σcredit
no ledger_account_balances.balance_minor < 0
tournament_escrow for <tid> = 0 after settlement
external_clearing balance = -(total bought) + (total paid out)     -- traces cash in vs cash out
```

## Traceability check (mandatory)

For B's journey, a single query chain must connect:
`payments.provider_reference` → `payments.completed_txn_id` (ledger) →
`ledger_entries` crediting B's `user_available` →
`entry_fee_debit` referencing `<tid>` →
`settle` txn `metadata.payouts[] .user_id = B` →
`payout_requests.reserve_txn_id / debit_txn_id / settle_txn_id` →
`payout_requests.provider_transfer`.

Record the query + its output in `docs/production-readiness/reconciliation/lifecycle-<date>.md`.

## PASS criteria
- Every Δ above matches to the PP.
- All five reconciliation identities hold exactly.
- The traceability chain resolves end to end by stable references.
- Cancellation variant: repeat steps 0–5, then `refund_tournament('<tid>','test cancel','<idem>')` → B and C each refunded 100 exactly once, organizer funding (550) returned, escrow → 0, `financial_state='refunded'`.
