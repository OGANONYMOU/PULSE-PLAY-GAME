# K2 — Ledger Reconciliation (B3)

Runs the legacy → double-entry backfill against a **staging DB restored from a
recent prod backup** and proves the economic totals. Read `F-ledger-backfill-review.md`
first (it lists a code fix to land in the same PR).

## Prereqs
- Staging project with prod data restored.
- K1 green (schema reproducible), all Phase-0..12 migrations applied to staging.
- `real_money_enabled = false`, `use_double_entry = false`, `operating_mode_real_money = false`.

## Procedure (staging SQL editor, as SUPER_ADMIN / service)

```sql
-- 0. snapshot legacy totals + classification
select case
    when ref_type in ('tournament_entry','tournament_refund','tournament_win','tournament_join','purchase','payout','admin_adjustment') then 'system'
    when reason ilike 'Joined tournament%' or reason ilike 'Entry fee:%' or reason ilike 'Refund:%' or reason ilike 'Tournament win:%' then 'system'
    else 'UNCLASSIFIED' end as bucket,
  count(*), sum(delta)
from public.pulsepoints_ledger group by 1;

select coalesce(sum(delta),0) as legacy_total from public.pulsepoints_ledger;

-- 1. run the backfill (idempotent)
select public.run_ledger_backfill_v1();

-- 2. reconcile
select * from public.v_backfill_reconciliation;

-- 3. invariants
select count(*) as neg_user  from public.ledger_account_balances where kind='user_available' and balance_minor < 0;
select count(*) as neg_escrow from public.ledger_account_balances where kind='tournament_escrow' and balance_minor < 0;
select count(*) as unbalanced from (
  select transaction_id from public.ledger_entries
  group by transaction_id
  having sum(case when direction='debit' then amount_minor else -amount_minor end) <> 0) x;

-- 4. quarantine adjudication — must reach 0
select * from public.ledger_backfill_review where not reviewed and quarantined <> 0 order by quarantined desc;
-- for each: investigate the user's pulsepoints_ledger rows; then
--   update public.ledger_backfill_review set reviewed=true, reviewer_id=auth.uid(),
--     reviewer_note='<decision>' where user_id='<uid>';
-- if a quarantined row is a legitimate credit, post a compensating admin_adjustment
--   via post_ledger_transaction (never edit the ledger).

-- 5. rerun-safety proof
select public.run_ledger_backfill_v1();   -- value_credited must be 0 this time
select * from public.v_backfill_reconciliation;   -- identical to step 2
```

## PASS criteria (numeric, all required)
1. `v_backfill_reconciliation.legacy_total == attributed_total + quarantined_total` — **exact**.
2. `v_backfill_reconciliation.user_available_total == attributed_total` — **exact** (no other activity yet).
3. `neg_user == 0`, `neg_escrow == 0`, `unbalanced == 0`.
4. `unreviewed_quarantines == 0` (every quarantine row `reviewed = true` with a note).
5. Second `run_ledger_backfill_v1()` returns `value_credited: 0` and the view is byte-identical.
6. Two-person sign-off recorded in `docs/production-readiness/reconciliation/backfill-v1-<date>.md`
   (template in `F-ledger-backfill-review.md`).

## On success
- `blockers.json` B3 → `verified` with the report path.
- Do **not** flip `use_double_entry` until K3/K4/K5 are also green.
