# Incorrect Wallet Balance (user report)

## 1. Establish the truth

```sql
-- authoritative (double-entry on)
select b.balance_minor
from public.ledger_accounts a
join public.ledger_account_balances b on b.account_id = a.id
where a.kind = 'user_available' and a.owner_user_id = :uid;

-- what the UI shows comes from user_spendable_balance()
select public.user_spendable_balance(:uid);
```

If `use_double_entry` is **off**, the UI sums `pulsepoints_ledger` — compare
against that instead.

## 2. Walk the history

```sql
select t.created_at, t.kind, t.reference, e.direction, e.amount_minor
from public.ledger_entries e
join public.ledger_accounts a on a.id = e.account_id
join public.ledger_transactions t on t.id = e.transaction_id
where a.owner_user_id = :uid and a.kind = 'user_available'
order by t.created_at;
```

Cross-check each line against: `payments` (purchases), `tournament_participants`
+ `join_tournament` (entry fees), `withdraw_from_tournament` (refunds),
`settle_tournament` output (prizes), `payout_requests` (redemptions).

## 3. Common causes

| Symptom | Cause | Fix |
|---|---|---|
| Purchase not reflected | webhook missed → `webhook-backlog.md` | `complete_purchase(ref)` after `paystack-verify` says ok |
| Entry fee charged, not in a tournament | `join_tournament` partial failure (shouldn't happen — it's atomic; if pre-Phase-1, likely) | compensating `admin_adjustment` credit + note |
| Balance too high | `suspected-pp-minting.md` | investigate before adjusting |
| Refund missing after cancellation | `refund_tournament` not run / stuck | re-run `refund_tournament` (idempotent) |

## 4. Adjust (only after root cause)

Compensating `admin_adjustment` transaction, `metadata` = `{reason, ticket}`.
Never edit ledger rows.
