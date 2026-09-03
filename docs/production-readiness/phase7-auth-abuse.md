# Phase 7 — Auth, KYC & Abuse Protection

## Done in this program

| Item | Where |
|---|---|
| MODERATOR ≠ ADMIN (client + DB) | Phase 1a (`AuthContext`, `App.tsx`, `AdminLayout`) + `is_platform_admin()` |
| KYC state machine table | `kyc_status` (Phase 3 migration) — `not_started/pending/verified/rejected/needs_review/expired`, `age_verified`, `dob`, `bank_verified` |
| Payout requires KYC | `request_payout()` checks `kyc_status.state = 'verified'` when `kyc_required_for_payout` flag on |
| Generic rate limiter | `rate_limit_check(bucket, limit, window)` (Phase 7 migration) |
| Verified-email / 18+ guards | `require_verified_email()`, `require_age_verified()` (Phase 7 migration) |
| Ban enforcement in join | `join_tournament()` rejects `profiles.is_banned` |
| Security headers / CSP | `vercel.json` (present; needs tightening — below) |
| Secret scanning in CI | `.gitleaks.toml` + CI job |

## Wiring still to do (in the consolidated Phase 6 migration)

Call the guards at the top of each RPC:

| RPC | Guards to add |
|---|---|
| `join_tournament` | `rate_limit_check('join', 20, '1 min')`; paid → `require_verified_email()` |
| `request_payout` | `rate_limit_check('payout', 5, '1 hour')`; `require_verified_email()`; `require_age_verified()` |
| `fund_tournament` / create-tournament | `rate_limit_check('create_tournament', 10, '1 hour')`; `require_verified_email()` |
| dispute creation | `rate_limit_check('dispute', 10, '1 hour')` |
| `set_platform_flag` | already SUPER_ADMIN-gated |

Auth endpoints (login, password reset, signup) are rate-limited by Supabase
Auth itself — confirm the project's Auth rate-limit settings are not at the
permissive defaults.

## Frontend still to build

1. **Email verification prompt** — after signup, block `/wallet`, tournament
   create, and paid join behind a "verify your email" interstitial; resend link.
   (Supabase: enable "Confirm email" in Auth settings — currently `signUp()` does
   not require it.)
2. **Password reset flow** — `supabase.auth.resetPasswordForEmail()` +
   `/auth/reset` page handling the recovery token. No UI exists today.
3. **Age gate** — a one-time DOB capture on first entry into a cash flow,
   writing `kyc_status.dob` + `age_verified`. Not a substitute for real KYC.
4. **KYC flow** — integrate the chosen vendor (D14); drive `kyc_status.state`.
5. **CSP** — remove `'unsafe-eval'` from `script-src`; move inline scripts to
   hashed/nonced. Vite supports `build.rollupOptions` + a CSP plugin; test the
   Paystack redirect + Supabase Realtime still work. Add `frame-src` for the
   Paystack checkout iframe if inline mode is used.
6. **Upload limits** — clips: enforce max size + MIME allow-list in the storage
   RLS policy and client; add a moderation queue hook for new clips.

## Compliance (external — see decision-log.md)

Age restrictions, AML/KYC obligations, Nigerian gaming/competition law,
NDPR data-privacy, and tax treatment must be reviewed and signed off before
`pp_redemption_enabled` is ever set true.
