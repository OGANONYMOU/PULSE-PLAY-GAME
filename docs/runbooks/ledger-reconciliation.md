# Ledger Reconciliation

Run: (a) **before** `pp_redemption_enabled` is ever turned on, (b) after any
SEV1, (c) at every monthly close.

## 0. Pre-double-entry: the P0-1 legacy problem

The pre-Phase-1 `pulsepoints_ledger` had an open INSERT policy — any user could
insert positive `delta` rows. If those policies were ever live in production
(the README's manual apply flow strongly implies `supabase_extended_migration.sql`
was run), **raw `sum(delta)` is not trustworthy** as a starting balance.

### Classify every ledger row

```sql
select
  case
    when reason ilike 'Joined tournament%'       then 'system:join_bonus'
    when ref_type = 'tournament_entry'           then 'system:entry_fee'
    when ref_type = 'tournament_refund'          then 'system:refund'
    when ref_type = 'tournament_win'             then 'system:prize'
    when ref_type in ('purchase','payout')       then 'system:money'
    else 'UNCLASSIFIED'                          -- <-- suspect: hand-review each
  end as bucket,
  count(*), sum(delta)
from public.pulsepoints_ledger
group by 1 order by 1;
```

Every `UNCLASSIFIED` credit is a candidate mint. Export them
(`\copy (select * from public.pulsepoints_ledger where <predicate>) to 'suspect.csv' csv header`),
review with the user's activity, and decide per row: legitimate (whitelist) or
minted (exclude).

## 1. Compute the reconciled balance per user

```sql
create temp table reconciled as
select user_id, sum(delta) filter (where <legit predicate>) as balance
from public.pulsepoints_ledger group by user_id;
```

## 2. Backfill the double-entry ledger

`supabase/migrations/…_phase2_backfill.sql` (author from the template in
`docs/architecture/financial-ledger.md` §7) posts, per user, **one**
`admin_adjustment` transaction crediting `user_available` with `reconciled.balance`
(counter-leg `admin_adjustment` account), `metadata = {"reason":"phase2 backfill",
"reconciliation_run":"<date>"}`.

## 3. Prove the invariants

```sql
-- no negative user balances
select * from public.ledger_account_balances where kind='user_available' and balance_minor < 0;

-- every transaction balances
select transaction_id, sum(case when direction='debit' then amount_minor else -amount_minor end) net
from public.ledger_entries group by 1 having sum(case when direction='debit' then amount_minor else -amount_minor end) <> 0;

-- Σ user_available + Σ user_pending + Σ escrow + Σ payout_pending
--   == Σ external_clearing (debit) + Σ platform_fee + Σ platform_revenue + Σ promo_liability
-- (accounting identity — must hold to the kobo)
```

## 4. Sign-off

Two people (eng + finance/ops) initial the run in the close ticket with: date,
total PP in circulation, total minted-and-excluded, external_clearing balance,
and the invariant query outputs (all empty / zero). Only then flip
`use_double_entry` and, later, `pp_redemption_enabled`.
