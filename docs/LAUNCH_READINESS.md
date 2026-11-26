# Launch readiness

Status: **NOT READY to open to the public.** Code is verified; the live database is not. See "Blockers".

## Verified (automated, all green)
| Check | Result |
|---|---|
| `tsc --noEmit` | clean |
| `eslint .` | 0 errors, 132 warnings (mostly `no-explicit-any`) |
| `npm test` (vitest) | 20 / 20 |
| `npm run test:db` (PGlite security suite) | 118 / 118 |
| `npm run test:e2e` (Playwright, production build) | 96 / 96, stable over repeated runs |
| `npm run build` | OK |
| `npm audit` | 0 vulnerabilities |

E2E coverage: every public route on desktop and mobile (no console errors, no horizontal scroll), route guards,
open-redirect defence, sign-in / wrong password / register validation + terms gate / forgot + reset password,
signed-in navbar + sign-out, mobile menu, all 15 admin pages, the PII access pattern (`my_profile`, `admin_profiles`),
join (paid, full, signed-out, server error) and withdraw through the RPCs with no direct money-table writes,
and axe WCAG A/AA scans on public and signed-in pages. Supabase is faked in the browser (`e2e/fixtures/mockSupabase.ts`),
so these tests prove the UI contract, not the database.

## Blockers (must be done before launch)
1. Verify the migrations against the real project (`vtvxbqxvbfbsnccraewq`): dump schema, run `supabase/tests/audit.sql`, back up, apply
   `20261126000001` and `20261126000002` in order, re-run the audit. Deploy the frontend in the same release.
2. Bootstrap the first SUPER_ADMIN via the SQL editor (the app can no longer self-promote anyone).
3. Move any dispute evidence already stored in the public `avatars` bucket.
4. Legal review of Terms and Privacy; payouts need KYC and a payment integration that does not exist.
5. Supabase Auth settings: CAPTCHA, rate limits, email templates, redirect URLs, SMTP.
6. Set `VITE_SITE_URL` (and optional contact emails, `VITE_ERROR_ENDPOINT`) in Vercel.

## Known gaps (not blockers)
- No Paystack / payout backend (UI says payouts are unavailable).
- `xp_events` / `profiles.xp` have no repo migration; `supabase/legacy/` should be replaced by a real baseline dump.
- Regenerate DB types (about 87 `any`, 72 `(supabase as any)`).
- Dead code: dispute / moderation / incident libs call RPCs and columns that do not exist; `Leaderboards.tsx` is unrouted.
- AdminContext still seeds placeholder `system` metrics (no longer displayed; the dashboard now measures real DB latency).
- Sybil farming of the capped join bonus is possible; no uptime/error-rate monitoring.
