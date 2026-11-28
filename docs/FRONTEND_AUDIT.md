# Frontend layer audit — 2026-11-27 (branch `design-apple-redesign`)

Method: `tsc -b`, `eslint` (JSON), `vitest`, `vite build` (chunk sizes), full Playwright suite (116 tests, built bundle, mocked Supabase),
targeted greps, and reading the guards/auth/state code. **Not done:** a live-Supabase session, manual visual review at each breakpoint,
Safari/Firefox, load. Findings marked *verified* were reproduced by a command or test; *static* means found by reading code.

## Baseline

| Check | Result |
|---|---|
| `tsc -b` | clean |
| `vitest` | 54/54 pass (11 files, all in `src/lib`; zero component/page tests) |
| `eslint` | **4 errors, 133 warnings** (93 `no-explicit-any`, 20 `set-state-in-effect`, 12 `only-export-components`) |
| `vite build` | OK. Entry `index` 365 kB (115 kB gz). Largest lazy: `AreaChart` 418 kB (recharts, admin only), `TournamentDetail` 143 kB, `supabase` 171 kB |
| Playwright | 105 pass / **11 fail** (see F5, F6, F12) |

## Findings, ranked

### P1 — wrong behaviour

**F1. Platform admins get `isAdmin=false` in the tournament organizer panel** *(verified by reading; `src/pages/TournamentDetail.tsx:1472`)*
`isAdmin={!!(user as any)?.role && ['ADMIN','MODERATOR'].includes((user as any).role)}`. `user` is the Supabase auth user; its `role` is
always `'authenticated'`, so this is always `false`. The panel then gates actions on `isAdmin || myRole in [...]`, and an admin who is not
host/staff has `myRole = 'admin'`, which is in none of those lists. Result: ADMIN/MODERATOR/SUPER_ADMIN cannot manage participants, record
results or run the lifecycle on tournaments they do not own, even though the page shows them the Organizer tab (line 928 computes it correctly).
Root cause: role predicate re-implemented per file with different role sets (F3) and an `any` cast hid the type error.

**F2. Auth race: stale profile after sign-out / user switch** *(static; `src/contexts/AuthContext.tsx:67-91`)*
`fetchProfile` uses a single boolean in-flight guard. (a) A late response calls `setProfile(p)` after `SIGN_OUT` already cleared it, so a
signed-out browser can briefly hold the previous user's profile, role included (`isAdmin` stays true while `user` is null). (b) If a focus
refresh is in flight when a different user signs in, the new user's fetch is silently dropped (`return null`) and the old profile stays.
(c) `refreshProfile()` after `updateProfile` is likewise dropped if a refresh is in flight, leaving the edit invisible until the next focus.

**F3. Role logic duplicated in ≥6 places with different role sets** *(static)*
`AuthContext.isAdmin` {ADMIN, SUPER_ADMIN, MODERATOR}; `TournamentCreateNew:684` same set re-typed; `TournamentDetail:928` same set re-typed;
`TournamentDetail:1472` {ADMIN, MODERATOR} (F1); `AdminOrganizers:176,466` {ADMIN, SUPER_ADMIN} (no MODERATOR); `AdminLayout:93` full-admin.
Backend is authoritative (RLS + SECURITY DEFINER checks); every client copy can drift from it, and one already has.

### P2 — accessibility / broken tests

**F4. 17 hand-rolled modals bypass Radix `Dialog`** *(verified by grep: `fixed inset-0` overlays in RewardShop, Clubs, AdminClubs, AdminDisputes,
AdminUpdates ×3, AdminMatches ×2, BRGameResultModal, Fixtureresultmodal, ShareModal, ReportModal, ShareResultCardModal, NotificationDropdown…)*
No `role="dialog"`/`aria-modal`, no focus trap, no Esc, no focus return, background still tabbable. The project already ships Radix Dialog/Sheet/Drawer.
**Not fixed in this pass** (large; see "Deferred").

**F5. Wallet a11y test fails: white on `purple-500` = 3.96:1 at 12 px** *(verified: Playwright `authed.spec.ts` `/wallet`)*
`FinanceSuiteTabs.tsx:523,798`. Needs ≥4.5:1.

**F6. Shop e2e test stale** *(verified)* `phases-1-to-5.spec.ts:41` clicks `/^redeem$/`; the button now reads "Redeem PP" (and there is a second "Buy ₦").

**F7. Text below the 11 px floor the HIG pass set** *(verified by grep: 21 × `text-[8|9|10px]`, MatchRoom, FinanceSuiteTabs, AdminFinance, RewardShop, OrganizerSpace, GamingIdCard…)*

**F8. Missing accessible names** *(verified)* icon-only buttons with no `aria-label`: AdminAnnouncements (toggle, delete) and MatchRoom (send chat). (Grep hits on Navbar and 3 `<img>` were false positives: the label/`alt` sit on a later line.) Rough count of inputs lacking `id`/`aria-label`: 147 of 179 (many are
label-wrapped, so this is an upper bound; the e2e axe suite found no `label` violations on tested pages).

### P3 — hygiene / maintainability

**F9. Lint is red (4 errors)**: `ui/sidebar.tsx:611` and `Leaderboards.tsx:163` (`react-hooks/purity`), plus 3 `no-useless-escape` in `lib/ocr/scoreOcr.ts`.
**F10. `Leaderboards.tsx` is unrouted dead code** (no route, no link). Product decision: route it or delete it. Left as is.
**F11. `/organizers` is a public route rendering `AdminOrganizers`** (`App.tsx:246`, linked from Home). It self-gates by role inside, so not a leak, but the name and the
route guard disagree; and its `isAdmin` omits MODERATOR (F3).
**F12. `e2e/_shots.spec.ts` is a screenshot tool, not a test**: requires `SHOTS_OUT`, so 9 tests fail on every `npm run test:e2e`. Gate it behind the env var.
**F13. Forms**: only `ui/form.tsx` references zod; no page uses a schema. 179 inputs, ~0 `maxLength`/`required` attributes found by grep. Validation is hand-rolled `toast.error` in
each submit handler (`validateStep` in TournamentCreateNew is the best example). Double-submit guard (`disabled={busy}`) present on 17 files; absent from
MobileStickyActions. Server remains authoritative (DB constraints/RPC checks) so this is a UX-consistency gap, not a security one.
**F14. Data layer**: 29 pages/components call `supabase.from/rpc` directly (19 query `profiles`); no shared query/cache layer (no react-query/SWR). Consequence: duplicate
requests across Navbar/page/panel, no stale-while-revalidate, ad-hoc loading/error states. `TournamentDetail` (1548 lines) re-queries `profiles.role` that `useAuth` already holds.
**F15. Large components**: AdminTournaments 2124, TournamentDetail 1548, GameDetail 1193, TournamentCreateNew 1148, AdminUsers 1117, AdminModeration 1099 lines.
**F16. Testing**: unit tests cover `src/lib` only. No component or page tests; e2e uses a mocked Supabase, so no test exercises real RLS/RPC from the browser.

### Checked, not a problem
- `AppContent` returning `<AppLoader/>` on `isLoading`: `isLoading` is only true on first load, never re-set, so there is no remount-on-refresh.
- Prize-pool cap in `TournamentCreateNew` duplicates a rule, but the DB enforces the same rule (`20261126000002_storage_and_economy_integrity.sql:162`); consistent today.
- Reward-shop NGN rate is read from `finance_settings.ngn_per_pp`; the `10` default only shows before load.
- Code splitting: every page is `lazy`; recharts is admin-only. Realtime: 8 `.channel(` vs 21 `removeChannel/unsubscribe` references; no leak found.
- `sidebar.tsx` `Math.random` is shadcn's skeleton width; fixed only to quiet the rule.

## Layer interaction notes
- F3→F1: duplicated role logic (business-logic layer) produced a wrong gate (component layer) that no test caught (testing layer).
- F2: state layer race can briefly drive the routing layer (`RequireAdmin` reads `isAdmin`) with a previous user's role.
- F14+F13: no shared data/validation layer is why each page re-implements loading, errors and checks.

## Remediation this pass (all on this branch)
| Finding | Change | Verified by |
|---|---|---|
| F1 | `TournamentDetail` passes the context `isAdmin` | new `e2e/admin-organizer.spec.ts`: **fails on the old line, passes on the fix** |
| F2 | `AuthContext.fetchProfile` uses a request-sequence counter; sign-out invalidates in-flight fetches | tsc/lint/e2e suite only. **No browser test reproduces the race**; fix is by inspection |
| F3 | `TournamentCreateNew` and `TournamentDetail` use context `isAdmin`. `AdminOrganizers` left alone: its set excludes MODERATOR, possibly on purpose | tsc + suite |
| F5 | wallet buttons `purple-500` to `purple-600` | `authed.spec` `/wallet` axe test now passes |
| F6 | shop test matches "Redeem PP" | `phases-1-to-5.spec` passes |
| F7 | 21 × `text-[8-10px]` to `text-[11px]` | grep = 0; not eyeballed for layout at each breakpoint |
| F8 | `aria-label` on 3 icon buttons | by inspection |
| F9 | lint errors 4 to 0 (warnings 133 to 129) | `eslint` |
| F12 | `_shots.spec.ts` skips unless `SHOTS_OUT` set | suite: 9 skipped, 0 failed |

After: `tsc` clean, `vitest` 54/54, `eslint` 0 errors, Playwright **107 passed / 9 skipped / 0 failed** (was 105 / 0 / 11 failed), plus the new admin test.

## Second pass (all on this branch)
| Finding | Change | Verified by |
|---|---|---|
| F2 | n/a (code unchanged) | new `e2e/auth-race.spec.ts`: **fails on the old AuthContext, passes on the fix** |
| F4 | new `ui/modal-shell.tsx` (Radix Dialog: role, focus trap/return, Esc, scroll lock); 16 hand-rolled modals now use it | new modal test in `phases-1-to-5.spec.ts` (focus enters, Esc closes); whole suite |
| F10 | `Leaderboards` routed at `/leaderboards` + footer link (your choice) | added to `routes.spec.ts` public-route checks (desktop + mobile) |
| F11 | explained, not changed: `/organizers` self-gates by role; `AdminOrganizers` excludes MODERATOR from "manage all" | n/a |
| a11y flake | `/tournaments` axe scan hit staggered fade-ins (1 in 40); settle wait 500 to 1500 ms | 15/15 repeats, then full suite |

Final: `tsc` clean, `eslint` 0 errors (130 warnings), `vitest` 54/54, Playwright **112 passed / 9 skipped / 0 failed**.

## Third pass: page splitting (mechanical, no logic changes)
Types, helpers and sub-components moved to sibling folders by script; every moved declaration keeps its code verbatim.

| Page | Before | After | New files |
|---|---|---|---|
| `admin/AdminTournaments` | 2124 | 1052 | `admin/tournaments/` types, utils, Badges, FilterPanel, TournamentDetailSheet |
| `TournamentDetail` | 1549 | 806 | `tournament-detail/` types, PlayerAvatar, MatchActionDrawer, TournamentTabs, WithdrawConfirmModal |
| `GameDetail` | 1193 | 740 | `game-detail/` types, HubCards |
| `TournamentCreateNew` | 1147 | 525 | `tournament-create/` config, Steps |
| `admin/AdminUsers` | 1117 | 653 | `admin/users/` types, Badges, Panels |
| `admin/AdminModeration` | 1099 | 652 | `admin/moderation/` types, CaseSheet |

Verified: `tsc` clean, `eslint` 0 errors (130 warnings, unchanged), `vitest` 54/54, all 102 route x viewport renders with 0 console/page errors and 0 overflow,
new `e2e/split-pages.spec.ts` (admin tournaments filter panel + detail sheet, game hub; the admin test also fails identically on the pre-split code without full row dates, so it is a fixture need, not a regression),
full Playwright **114 passed / 9 skipped / 0 failed**.

## Fourth pass: remaining items
| Item | Change | Verified by |
|---|---|---|
| Pages > 1000 lines | `AdminTournaments` 1052 to 730 (create/edit dialogs extracted), `AdminIncidents` 1055 to 542; no page is over 900 lines now | tsc, suite |
| Drawer backdrops | AdminDisputes, AdminMatches, tournament match drawer wrapped in `ModalShell` | tsc, suite |
| Lint | warnings 130 to 112: 4 exhaustive-deps fixed (stable callbacks, moved `calculateStats`), 2 stale disables removed, react-refresh scoped off for shadcn/context files | eslint: 0 errors |
| F13 validation | `lib/validation.ts` (zod): shared email/password/username rules, register schema, tournament step + numeric bounds (negative fee/prize, <2 players now rejected). Used by Register, Forgot/Reset password, TournamentCreate | `validation.test.ts` (8 tests) + auth e2e |
| F14 cache | `lib/cachedQuery.ts` (60 s TTL, no failure caching, prefix invalidation) + `gamePicker()` for Clubs/ClipUpload/AdminUpdates; AdminGames invalidates on save/delete | `cachedQuery.test.ts` (4 tests) |
| Cross-browser | Playwright projects `firefox` and `webkit` for a11y, auth flows, routes and the regression specs | 236 pass across 3 browsers |

### Test-isolation bug found and fixed (important)
Port 5173 was held by a pre-existing `vite` dev server, and `reuseExistingServer` made every earlier Playwright run test **that** server (real `.env.local`, live realtime websocket to the real project, no production build) instead of a fresh bundle with the placeholder backend.
Fixed: dedicated port 4173, `reuseExistingServer: false`, realtime websocket and `/_vercel/*` stubbed in `mockSupabase`. Tests now never reach a real backend. Re-run: all green.
Also found and fixed: stray typed text had corrupted `.env.local` (`tailVITE_SUPABASE_URL=`) and `.env.example` line 1; only the stray prefixes were removed.

Final: `tsc` clean, `eslint` 0 errors (112 warnings: 90 `any`, 21 set-state-in-effect, 1 react-refresh), `vitest` 66/66, Playwright **236 passed / 9 skipped / 0 failed** (chromium + firefox + webkit).

## Fifth pass: lint to zero, e2e stability
| Item | Change |
|---|---|
| `no-explicit-any` 90 to 0 | 102 scattered `(supabase as any)` casts replaced by one documented export, `supabaseUntyped` in `lib/supabase.ts` (remove it once `database.ts` is regenerated); payload casts dropped; e2e fixtures typed; `window.requestIdleCallback` and organizer-panel props typed |
| `set-state-in-effect` 21 to 0 | Navbar menu now derived from the path it was opened on (new `navbar-mobile.spec.ts`); 3 unused realtime hooks deleted; 17 fetch-on-mount loaders carry a reasoned `eslint-disable-next-line` (their loaders own the loading flag because Retry/refresh reuse them) |
| `react-refresh` 1 to 0 | `prefetchRoute` moved from `App.tsx` to `lib/prefetchRoute.ts` |
| e2e stability | Realtime websocket mock only on Chromium (Firefox/WebKit interception destabilised browsers). Running all three engines in one `playwright test` intermittently hangs worker shutdown even when all tests pass, so cross-browser is opt-in: `npm run test:e2e:cross` |

Final: `tsc` clean, `eslint` **0 errors, 0 warnings**, `vitest` 66/66, `npm run test:e2e` **115 passed / 9 skipped, exit 0**, `npm run test:e2e:cross` **122 passed, exit 0 (twice)**.

## Still open
- DB types are still stale: regenerate `src/types/database.ts` from a migrated database, then set `supabaseUntyped = supabase` and delete the casts. (A generation attempt from the local replica needed that database's password; it was not read.)
- No component/page unit tests (vitest runs in node); no e2e against a real Supabase.
- The 17 loader exemptions are the remaining effect debt; a data library (react-query) would remove them.
- Tournament-create validation does not know server limits; no DB constraint found for the username rule.
- Branch not pushed; no PR (your choice).
