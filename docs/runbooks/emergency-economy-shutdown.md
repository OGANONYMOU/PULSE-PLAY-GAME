# Emergency Economy Shutdown

**Goal:** stop all real-money movement in seconds, without taking the site down.

## Do it

As a SUPER_ADMIN, in the Supabase SQL editor:

```sql
select public.set_platform_flag('real_money_enabled', false);
```

`real_money_enabled` is the master gate. `platform_flag()` returns `false` for
`pp_purchase_enabled`, `pp_redemption_enabled`, `paid_registration_enabled`,
and `payout_processing_enabled` whenever the master is off — so purchases,
redemptions, paid tournament entry, and settlement all refuse server-side. The
client also reads the flags and hides the affected UI within one page load.

To be extra explicit you can also flip the specific flags:

```sql
select public.set_platform_flag('pp_purchase_enabled', false);
select public.set_platform_flag('pp_redemption_enabled', false);
select public.set_platform_flag('paid_registration_enabled', false);
select public.set_platform_flag('payout_processing_enabled', false);
select public.set_platform_flag('use_double_entry', false);   -- freezes ledger posting path
```

## What still works

- Sign in / sign up, browsing, free tournaments, community, admin, moderation.
- In-flight Paystack webhooks are still **recorded** in `payment_events` but the
  RPCs they call will refuse to move value — reconciliation replays them once
  the flags are restored.

## Verify it took

```sql
select key, enabled from public.platform_flags order by key;
select public.platform_flag('pp_purchase_enabled');   -- expect f
```

## Restore

Only after the incident is understood and `ledger-reconciliation.md` is green:

```sql
select public.set_platform_flag('real_money_enabled', true);
select public.set_platform_flag('use_double_entry', true);
-- then the specific flags, one at a time, watching dashboards between each
```

The toggle is recorded in `platform_flags.updated_by/updated_at` and in
`audit_logs`.
