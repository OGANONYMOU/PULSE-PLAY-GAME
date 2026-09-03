# Decision Log

Reasonable defaults chosen during the remediation program so work could
proceed. Each needs an owner to confirm or override **before** the relevant
feature goes live. `OPEN` = still needs a human decision. `DEFAULTED` = a safe
value is in the code and will ship unless changed.

| # | Decision | Status | Interim value / where |
|---|---|---|---|
| D1 | `platform_fee_bps` (rake on tournament pools) | DEFAULTED | 1000 (10%) — `platform_settings.platform` + `tournaments.platform_fee_bps` |
| D2 | Do entry fees add to the prize pool, or are they platform revenue (organizer-funded model)? | OPEN | revenue; organizer can opt in — `tournament-economy.md` §1A |
| D3 | `min_participants` for entry-fee-funded tournaments | DEFAULTED | 4 — `tournaments.min_participants` |
| D4 | Withdraw window + `withdraw_fee_bps` | DEFAULTED | full refund until `registration_closes`, 0 fee |
| D5 | `result_dispute_window` before settlement | DEFAULTED | 48h from last match — `tournaments.result_dispute_window` |
| D6 | Cancellation fee retention | OPEN (needs legal) | 0% retained |
| D7 | Launch value of `loyalty_join_grant` (PP for joining) | DEFAULTED | 0 (off) — the exploitable +10 trigger was removed |
| D8 | Default `prize_distribution` | DEFAULTED | `[{1,7000},{2,2000},{3,1000}]` bps |
| D9 | **Canonical domain** — `.app` vs `.gg` | OPEN | code uses `VITE_SITE_URL` (default `pulseplay.app`); `index.html` og:url, `public/sitemap.xml`, `public/robots.txt` all hardcode `pulseplay.app` and must be updated together |
| D10 | PP ↔ ₦ conversion | DEFAULTED | 1 PP = ₦1 (`pp_per_kobo = 0.01`, `kobo_per_pp = 100`) — `platform_settings` |
| D11 | Purchase min / max | DEFAULTED | ₦1,000 / ₦500,000 — `platform_settings.purchase` |
| D12 | Payout min / daily cap / daily request count | DEFAULTED | 500 PP / 200,000 PP / 3 — `platform_settings.payout` |
| D13 | Are promotional PP grants cash-redeemable? | OPEN | NO — tracked via `promo_liability`; redeemable = `user_available − promo outstanding` |
| D14 | KYC / identity vendor for payouts | OPEN (external) | `kyc_status` state machine exists; no provider wired; `kyc_required_for_payout = true` |
| D15 | Auto-approve threshold for payouts (skip manual review) | OPEN | none — every payout is `review_required` → admin `approve_payout()` |
| D16 | Can an organizer enter their own paid tournament? | DEFAULTED | no (`allow_organizer_entry = false`); `join_tournament` will reject it |
| D17 | search_path hardening level | DEFAULTED | `pg_catalog, public, pg_temp` on all definer fns; Phase 6 tightens to `''` + fully-qualified after consolidation |
| D18 | Error monitor | OPEN (external) | Sentry bootstrap present, dormant until `VITE_SENTRY_DSN` + `npm i @sentry/react` |
| D19 | `pulsepoints_balances` table removal | PLANNED | deprecated + read-only now; dropped in Phase 6 baseline-reconcile migration |
| D20 | When to flip `use_double_entry` / `real_money_enabled` | OPEN | after `ledger-reconciliation.md` sign-off + compliance (below) |

## External launch dependencies (not solvable in code)

- **Compliance sign-off** covering: Nigerian gaming/competition law, payments &
  consumer-protection, data privacy (NDPR), 18+ age restrictions, AML/KYC, tax.
  Record the reviewer + date here before `pp_redemption_enabled` is ever `true`.
- **Paystack** live account, business verification, secret key provisioned as an
  Edge Function secret, webhook URL configured, transfers/payouts enabled on the
  account.
- **KYC vendor** contract + integration (D14).
- **Sentry** (or equivalent) project (D18).
