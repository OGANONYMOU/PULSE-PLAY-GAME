# E2E (Playwright)

`npm run test:e2e` — spins up `npm run dev` and runs `e2e/*.spec.ts`.

## Current specs
- `home.spec.ts` — landing + nav (pre-existing)
- `kill-switch.spec.ts` — wallet auth gate, robots/sitemap, `/organizers` no longer an open admin surface

## Still to write (Phase 10 target — need a seeded test Supabase project)

Auth env: set `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` to a **dedicated
test project** (never production) and seed users via `supabase/seed.sql`.
Assertions must check DB outcomes (via a service-role fixture), not just toasts.

| Spec | Flows |
|---|---|
| `auth.spec.ts` | signup + email verification gate, login, logout, password reset, Google OAuth boundary |
| `tournament-join.spec.ts` | free join; paid join blocked while flag off; paid join success with balance; double-click → one seat; withdraw → refund row |
| `wallet.spec.ts` | buy-PP hidden while `pp_purchase_enabled` off; purchase pending state; transaction list renders; redeem disabled |
| `admin-rbac.spec.ts` | MODERATOR can reach `/admin/moderation` but NOT `/admin/users` / `/admin/settings`; USER bounced from `/admin`; ADMIN full access |
| `settlement.spec.ts` | organizer funds → registration → lock → settlement window → settle → winner balances; refund on cancel |
