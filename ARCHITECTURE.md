# PulsePlay — Architecture

## Shape

A **Vite + React 19 SPA** talking **directly to Supabase** (Postgres + RLS +
`rpc()` + Realtime + Storage). There is no bespoke API server. "Backend" =
Postgres functions, RLS policies, and **Supabase Edge Functions** (Deno) for the
few things that must run with a trusted secret (Paystack).

```
┌────────────────────────────────────────────────────────────────────┐
│ Browser / Mobile web  (React SPA, react-router v7, all routes in    │
│ src/App.tsx, lazy-loaded)                                           │
│   • anon Supabase client (RLS-scoped)   • no secrets                │
└───────────┬───────────────────────────────────┬────────────────────┘
            │ PostgREST / RPC / Realtime         │ functions.invoke()
            ▼                                     ▼
┌───────────────────────────────┐   ┌──────────────────────────────────┐
│ Supabase Postgres             │   │ Edge Functions (Deno, service    │
│  • RLS: deny-by-default on     │   │ role, secrets)                    │
│    financial/integrity tables  │   │  • paystack-purchase-init         │
│  • SECURITY DEFINER RPCs =     │◄──┤  • paystack-verify                │
│    the only value-moving path  │   │  • paystack-webhook (HMAC-gated)  │
│  • double-entry ledger         │   └───────────────┬──────────────────┘
│  • pg_cron integrity jobs      │                   │ HTTPS
└───────────────┬───────────────┘                   ▼
                │                          ┌───────────────────┐
                │ pg_net (reconcile)       │ Paystack          │
                └─────────────────────────►│ charges + transfers│
                                           └───────────────────┘
```

## Trust boundary (the one rule)

**The client is never trusted with value.** Every balance-changing operation is
a `SECURITY DEFINER` Postgres function or a service-role Edge Function that:
1. authenticates the caller,
2. checks `platform_flag(...)`,
3. locks the scope row (`FOR UPDATE`),
4. validates against DB state (never request payloads),
5. posts **one balanced, idempotent** `ledger_transaction`,
6. writes audit / outbox rows.

Direct client writes to `pulsepoints_ledger`, `pulsepoints_balances`,
`tournament_wallet_transactions`, `ledger_*`, `payments`, `payout_requests`,
`tournament_participants` (self), `gamercred_scores`, `audit_logs` are **revoked**.

## Money model

See `docs/architecture/financial-ledger.md` and
`docs/architecture/tournament-economy.md`.

- Accounts (`ledger_accounts`): `user_available`, `user_pending`,
  `tournament_escrow`, `platform_fee`, `platform_revenue`, `external_clearing`,
  `payout_pending`, `refund_clearing`, `promo_liability`, `admin_adjustment`.
- Every movement = a balanced `ledger_transaction` of a fixed `kind` with ≥ 2
  `ledger_entries` (Σ debit = Σ credit, enforced by a deferred constraint
  trigger). Rows are immutable.
- Spendable balance = `user_spendable_balance(uid)` — sums the `user_available`
  account (or, until `use_double_entry` is flipped, the locked
  `pulsepoints_ledger`).

## Key flows

| Flow | Entry point | Server |
|---|---|---|
| Join tournament | `join_tournament(tid, ign, client_request_id)` RPC | atomic: lock → validate → `entry_fee_debit` (user_available → escrow) → seat → counter |
| Buy PP | Edge `paystack-purchase-init` → Paystack → Edge `paystack-webhook` | `create_pending_purchase` → (webhook, re-verified) `complete_purchase` (user_pending → user_available) |
| Redeem PP | `request_payout()` RPC → admin `approve_payout()` → Edge transfer → `paystack-webhook` | `withdrawal_reserve` → `withdrawal_debit` → `withdrawal_completed` \| `withdrawal_failed` (returns funds once) |
| Settle tournament | `settle_tournament(tid, key)` RPC (cron opens the window) | payouts = `escrow × prize_distribution bps`; blocked by open disputes; idempotent on `financial_state` |
| Cancel / refund | `refund_tournament(tid, reason, key)` RPC | per-participant idempotent `entry_fee_refund`; organizer funding returned |

## Auth & roles

- Supabase Auth (email/password + Google OAuth, PKCE). `AuthContext` exposes
  `isSuperAdmin` ⊂ `isAdmin` (ADMIN/SUPER_ADMIN) and a separate `isModerator`.
- Routes: `/admin` parent = `RequireStaff`; sensitive children = `RequireAdmin`.
  DB mirrors this: `is_platform_admin()` / `is_platform_super_admin()` (no
  MODERATOR) back the financial/role policies; `is_admin_or_moderator()` backs
  the moderation-queue policies only.

## Feature flags / kill switch

`platform_flags` table, read via `platform_flag(key)` (definer,
`search_path=''`), written only via `set_platform_flag()` (SUPER_ADMIN).
`real_money_enabled` is the master gate for `pp_purchase_enabled`,
`pp_redemption_enabled`, `paid_registration_enabled`,
`payout_processing_enabled`. `use_double_entry` switches the ledger path.

## Scheduled integrity (pg_cron → `run_job()` → `job_runs`)

`lock_due_tournaments`, `autocancel_underfilled`, `open_settlement_window`,
`invariant_checks` (negative balances / unbalanced txns / negative escrow →
alert), `reconcile_payments`.

## Frontend layout

`src/pages/**` (routes) · `src/components/ui/**` (shadcn/radix) ·
`src/components/**` (feature) · `src/hooks/**` · `src/lib/**` (supabase client,
killSwitch, log, monitoring, platformStats) · `src/contexts/**` (Auth, Theme,
Admin, Currency).

## Migrations

`supabase/migrations/*.sql` is the **only** source of truth (see
`docs/database/migration-strategy.md`). The 14 root `supabase_*.sql` scripts are
historical and being archived. `supabase db reset` must reproduce production
after the `..._baseline_reconcile.sql` migration lands.

## CI

`.github/workflows/ci.yml`: lint · typecheck · build · console.* gate · Playwright ·
`supabase db reset` from zero + determinism re-check + pgTAP + generated-types
drift · gitleaks · `npm audit`.

## Deploy

Vercel (SPA, `vercel.json` headers/CSP/caching). Edge Functions via
`supabase functions deploy`. DB via `supabase db push` (staging → prod, with a
backup). See `docs/database/migration-strategy.md` §7.
