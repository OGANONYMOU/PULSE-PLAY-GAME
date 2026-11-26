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

## Blockers (must be done before launch): all are yours, see `supabase/release/README.md`
1. Back up, then run `./supabase/release/apply.sh` (production fails 11 of 16 `verify.sql` checks today; after it, all pass).
2. Deploy this frontend right after, with `VITE_SITE_URL` set in Vercel.
3. Create your first SUPER_ADMIN (`supabase/release/bootstrap_super_admin.sql`).
4. Supabase dashboard: email templates, Site/Redirect URLs, your own SMTP sender, CAPTCHA (`docs/EMAIL_TEMPLATES.md`).
5. Delete or move two files in the public `avatars` bucket.
6. Legal review of Terms and Privacy; real-money payouts would need identity checks and a payment provider (not built).

## Known gaps (not blockers)
- Unstarted tournaments never expire (cancelling needs refunds: your decision).
- Realtime, real SMTP delivery, Safari/Firefox and load are untested (see `docs/AUDIT_FINAL.md`).
- Types: regenerate the database types to remove ~87 `any`; 132 lint warnings, 0 errors.
- Dead code: some dispute/moderation helper libraries; `Leaderboards.tsx` is unrouted.
- A sybil farmer can still collect the capped join bonus with many accounts.
