# K7 — Production Activation (staged, reversible)

Only start when **K1–K6 are green on staging** and `docs/production-readiness/
decision-log.md` records the compliance/legal sign-off (B6), Paystack **live**
account (B4), and KYC vendor live (B5).

Money capabilities stay OFF through the entire schema/code deploy. Activation is
a separate, staged, human-gated sequence with a rollback point after each stage.

## Stage P0 — deploy with money OFF
1. `pg_dump "$PROD_DB_URL" -Fc -f prod-$(date +%F).dump` — record the restore command in the release ticket.
2. Deploy freeze; announce.
3. `supabase db push --linked` (prod). Baseline is a near-no-op here.
4. `supabase functions deploy` all functions. `supabase secrets set` the **live** Paystack key + `APP_ORIGIN`.
5. Deploy the frontend (Vercel).
6. **Verify (no money moved):**
   - `select key, enabled from public.platform_flags order by key;` → `operating_mode_real_money`, `real_money_enabled`, `pp_*`, `payout_processing_enabled`, `use_double_entry` all **false**.
   - `select count(*) from public.ledger_accounts where kind='external_clearing';` → 1.
   - `select proname from pg_proc where pronamespace='public'::regnamespace and prosecdef and (proconfig is null or not exists (select 1 from unnest(proconfig) c where c like 'search_path=%'));` → **0 rows**.
   - `npm run readiness:beta` against the prod env → PASS.
   - Sentry receiving; `job_runs` populating.
7. **Rollback point R0:** restore from the P0 step-1 dump; redeploy the previous frontend/functions.

## Stage P1 — ledger cutover
8. Run K2 (backfill + reconciliation) against **prod** data in a maintenance window. Two-person sign-off.
9. `select public.set_platform_flag('use_double_entry', true);` (still no purchase/entry/payout).
10. Watch `job_invariant_checks` for one hour: 0 breaches.
11. **Rollback:** `set_platform_flag('use_double_entry', false)` reverts reads to the flat ledger; the double-entry rows are harmless history.

## Stage P2 — purchases, internal only
12. `set_platform_flag('operating_mode_real_money', true)`, `..('real_money_enabled', true)`, `..('pp_purchase_enabled', true)`.
13. Gate to staff: until a per-account allowlist exists, keep the Buy UI hidden except for staff accounts (feature-flag on `profile.role` or an allowlist table).
14. One staff member makes **one real ₦-minimum purchase**. Reconcile the chain (K3 scenario 1 on live). 
15. 24–48h soak. `webhook_rejections`, purchase success rate, Sentry.
16. **Rollback:** `set_platform_flag('pp_purchase_enabled', false)` — pending purchases reconcile via the cron.

## Stage P3 — broaden purchases
17. Remove the staff gate on Buy. Watch dashboards.

## Stage P4 — paid tournaments
18. `set_platform_flag('paid_registration_enabled', true)`.
19. Run **one** controlled real paid tournament (staff + opted-in testers, tiny entry fee). Settle. Full K5 reconciliation on live.
20. Broaden.

## Stage P5 — payouts, internal only
21. `set_platform_flag('pp_redemption_enabled', true)`, `..('payout_processing_enabled', true)`.
22. Keep every payout `review_required` → manual `approve_payout` (no auto-approve until D15 is decided).
23. One staff member redeems a minimum amount to a real bank account (K4 on live). Reconcile.
24. Broaden redemption **last**, with KYC gating enforced and manual approval retained until volume justifies an auto-approve threshold.

## Always available
`select public.set_platform_flag('real_money_enabled', false);` (SUPER_ADMIN) —
one statement, server-enforced, halts purchase/redemption/paid-entry/settlement.
See `docs/runbooks/emergency-economy-shutdown.md`.
