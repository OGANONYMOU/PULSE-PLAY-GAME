# Suspected PulsePoints Minting

## Detect

- `audit_logs` / dashboards show `user_available` growth with no matching
  `payments` or `settle` transactions.
- A user's balance >> their purchase + prize history.
- Pre-Phase-1 only: any `pulsepoints_ledger` INSERT from a non-`postgres` role.

## Confirm

```sql
-- Post-double-entry: credits to user_available with no legitimate source txn kind
select a.owner_user_id, t.kind, t.reference, e.amount_minor, t.created_at
from public.ledger_entries e
join public.ledger_accounts a on a.id = e.account_id and a.kind = 'user_available'
join public.ledger_transactions t on t.id = e.transaction_id
where e.direction = 'credit'
  and t.kind not in ('purchase_completed','prize_payout','entry_fee_refund',
                     'organizer_funding_return','withdrawal_failed','promo_grant','admin_adjustment')
order by t.created_at desc;
```

If rows appear, `post_ledger_transaction` was called with an unexpected kind, or
a SECURITY DEFINER function is crediting incorrectly — find the caller.

## Contain

1. `emergency-economy-shutdown.md` — flip `real_money_enabled` off.
2. Identify the code path (recent migration? new RPC? leaked service key →
   `service-role-key-exposure.md`).
3. Ban implicated accounts (`update public.profiles set is_banned = true where id = any(:ids)`).
4. Freeze payouts for implicated users: reject their `payout_requests`
   (`select public.set_platform_flag('pp_redemption_enabled', false)` already
   did this globally; per-user, set `state='rejected'`).

## Remediate

- Fix the code path; add a pgTAP test that fails on the exploit.
- Reverse illegitimate value with compensating `admin_adjustment` transactions
  (debit `user_available`, credit `admin_adjustment`), `metadata.reason` =
  incident id.
- Run `ledger-reconciliation.md` fully before restoring flags.
