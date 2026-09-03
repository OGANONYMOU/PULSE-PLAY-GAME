# Production-Readiness Remediation — Program Status

Started from a ~52/100 baseline (see `00-baseline-audit.md`). This program is
**code + schema + docs authored in the repo**; migrations are **not applied** to
any database — the team runs them against a disposable environment first, per
`../database/migration-strategy.md`.

## Commits (on `main`)

| Phase | Commit | What landed |
|---|---|---|
| 0 | `feat(security): Phase 0` | baseline audit; `platform_flags` kill switch (all money OFF); `killSwitch.ts`; client paid-entry / redeem gates |
| 1a | `fix(authz): Phase 1a` | MODERATOR ≠ ADMIN (client); `/organizers` guarded; `RequireStaff`/`RequireAdmin` split |
| 1b/1c | `feat(security): Phase 1b/1c` | lock `pulsepoints_ledger` (append-only, no client write), `pulsepoints_balances`, `tournament_wallet_transactions`, participants, `br_game_results`, `gamercred_scores`, `audit_logs`; `search_path` pinned on all definer fns; **`join_tournament()`** atomic idempotent RPC; both join paths rewired |
| 2 | `feat(economy): Phase 2` | double-entry `ledger_accounts/transactions/entries`, immutability + balanced-txn triggers, `post_ledger_transaction()`, `user_spendable_balance()`; ledger + economy design docs |
| 3–5 | `feat(payments): Phases 3-5` | `payments`/`payment_events`/`kyc_status`/`payout_requests`/`platform_settings`; purchase + payout + settlement + refund RPCs; Paystack Edge Functions (init, verify, HMAC webhook) |
| 6 | `build(ci): Phase 6` | migration-strategy doc; `.github/workflows/ci.yml` (reset-from-zero, determinism, pgTAP, types drift, gitleaks, audit); pgTAP suites; `.gitleaks.toml` |
| 8–9 | `feat(ops): Phases 8-9` | `pg_cron` integrity jobs + `job_runs`; `log.ts`/`monitoring.ts` (Sentry, dormant); monitoring + incident-response docs; 10 runbooks |
| 10 | `test: Phase 10` | pgTAP for join / settlement / roles; e2e containment specs |
| 11 | `chore: Phase 11` | delete dead `TournamentCreate.tsx`; `robots.txt` / `sitemap.xml`; `.env.example` split; `decision-log.md`; `ARCHITECTURE.md`; archive stray SQL |
| 7 | `feat(security): Phase 7` | `rate_limit_check()`, `require_verified_email()`, `require_age_verified()`; auth/abuse doc |

## What is now TRUE in the code

- Real-money capabilities are **off by default** and server-enforced.
- The client **cannot** mint PulsePoints, overwrite a balance, fabricate a wallet
  transaction, self-seat into a tournament, write the audit log, or set its own
  GamerCred — RLS revokes the writes; RPCs are the only path.
- Tournament joins are **one atomic idempotent** server call.
- A double-entry ledger exists with enforced balance + immutability.
- Every value flow (purchase / payout / settlement / refund) has an idempotent,
  flag-gated RPC and posts balanced transactions.
- CI can prove the schema reproduces from zero and the security invariants hold.

## What still blocks a real-money launch

### Must be done by the team (code exists, needs applying / finishing)
1. **Apply the migrations** to staging, then prod, in order
   (`20260904000000` → `…000800`), preceded by the reviewed
   `…_baseline_reconcile.sql` (`../database/migration-strategy.md` §3).
2. **Backfill + reconcile** the ledger (`../runbooks/ledger-reconciliation.md`)
   before flipping `use_double_entry`, because pre-Phase-1 balances may include
   minted PP.
3. **Wire the Phase 7 guards** into the RPC bodies (see `phase7-auth-abuse.md`).
4. **Frontend auth gaps**: email-verification interstitial, password-reset page,
   age-gate capture, KYC flow, payout request UI, tighten CSP.
5. **Regenerate `src/types/database.ts`** and replace financial-path `as any`.
6. **Install `@sentry/react`**, set `VITE_SENTRY_DSN`, wire source-map upload.
7. **Write the remaining e2e specs** against a seeded test project (`e2e/README.md`).
8. **Consolidate** the 14 root `supabase_*.sql` into `_archive/sql/` once the
   baseline-reconcile migration captures them.

### External (cannot be closed in code) — `decision-log.md`
- Compliance/legal sign-off (gaming law, payments, NDPR, 18+, AML/KYC, tax).
- Paystack live account + secret key + transfers enabled.
- KYC vendor.
- Confirmed canonical domain (D9).
- The `OPEN` decisions D2, D6, D13, D15.

## Go/No-Go

- **Closed beta / play-money:** ready once Phase 0 + Phase 1 migrations are
  applied and paid tournaments are disabled.
- **Real money:** blocked on the two lists above. Do not set `real_money_enabled`
  / `pp_redemption_enabled` true until every item is signed off.
