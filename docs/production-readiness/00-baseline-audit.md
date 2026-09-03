# Phase 0 — Baseline Audit & Containment

**Date:** 2026-09-04
**Author:** Principal engineer (production-readiness remediation program)
**Repo state:** branch `main`, last app commit `af321fe` ("resolve tournament creation failure and cascading schema drift bugs")
**Mode for this program:** author files only — **no migrations are applied to any database by this work**. All SQL is delivered as migration files + tooling for the team to review and run against a disposable environment first.

---

## 1. How verification is done in this repo

| Check | Command | Status today |
|---|---|---|
| Type-check | `npm run build` (runs `tsc -b` then `vite build`) | ✅ passes |
| Lint | `npm run lint` (`eslint .`) | ✅ 0 errors, 128 warnings (pre-existing) |
| E2E | `npm run test:e2e` (`playwright test`) | ⚠️ 1 spec only — `e2e/home.spec.ts` |
| DB reset / migration determinism | *none* | ❌ not implemented |
| CI | *none* — no `.github/workflows` | ❌ not implemented |
| Error monitoring | *none* (only `@vercel/analytics`, `@vercel/speed-insights`) | ❌ not implemented |

No local Supabase stack is currently configured for reset testing (`supabase/config.toml` exists; `supabase start` needs Docker). Migration consolidation (Phase 6) delivers the tooling; running it is a team step.

---

## 2. Confirmed vulnerabilities (verified against current code + SQL)

### P0-1 — Users can mint PulsePoints via the ledger INSERT policy
- **Where:** `supabase_extended_migration.sql:174-175` and `supabase_tournament_engine.sql` (policy *"Authenticated can insert ledger entries"* / *"Users see own ledger"* variants)
  ```sql
  create policy "Authenticated can insert ledger entries"
    on public.pulsepoints_ledger for insert with check (auth.uid() = user_id);
  ```
- **Impact:** Balance is `sum(delta)` (`useWallet.ts:46`, `deduct_entry_fee` `supabase_tournament_engine.sql:672`). Any authenticated user can `insert into pulsepoints_ledger (user_id, delta, reason, balance_after) values (<self>, 1000000, 'x', 1000000)` from the browser anon client and instantly hold arbitrary balance. With the intended 1 PP = ₦1 redemption, this is direct cash-loss.
- **Comment in the migration even says** the policy should be *"System insert only"* — the replacement policy contradicts that intent.

### P0-2 — Users can directly overwrite their balance row
- **Where:** `supabase/migrations/20260622000001_tournament_system.sql:20-23`
  ```sql
  CREATE POLICY "pp_own" ON public.pulsepoints_balances FOR ALL USING (auth.uid() = user_id);
  ```
- **Impact:** `pulsepoints_balances` is defined **twice** — as a VIEW (`supabase_extended_migration.sql:155`, `sum(delta)`) and as a TABLE with a mutable `balance integer` column (`20260622000001_tournament_system.sql:8`). The TABLE + `FOR ALL` policy lets a user run `update public.pulsepoints_balances set balance = 999999999 where user_id = auth.uid()`. Current UI reads the ledger sum, so the table may be unused by the app — but it is a live write surface and a second, conflicting source of truth.

### P0-3 — Users can fabricate wallet transactions
- **Where:** `supabase_tournament_engine.sql:169-172`
  ```sql
  create policy "System insert transactions"
    on public.tournament_wallet_transactions for insert with check (auth.uid() = user_id or <is admin/mod>);
  ```
- **Impact:** A user can insert their own `prize_payout` / `refund` / `entry_fee` rows. Pollutes the wallet history UI (`Wallet.tsx`) and any audit/reconciliation that trusts this table.

### P0-4 — Paid tournament registration bypasses fee deduction entirely
- **Where:** `src/pages/Tournaments.tsx:399`
  ```ts
  await (supabase.from('tournament_participants') as any).insert({ tournament_id: t.id, user_id: user.id });
  ```
  vs. `src/pages/TournamentDetail.tsx:979` which *does* call `deduct_entry_fee` first.
- **Impact:** The main tournament-list "Register" button never charges the entry fee. Two divergent join implementations; the list-page one is free-entry for paid tournaments. Also `tournament_participants` INSERT policy is `with check (auth.uid() = user_id)` (`supabase_trust_migration.sql:24`), so the fee is only ever a client-side courtesy call anyway.

### P0-5 — Entry-fee charge and seat creation are not atomic
- **Where:** `TournamentDetail.tsx:977-999` — `deduct_entry_fee` RPC, then a separate `.insert(tournament_participants)`, then a separate `rejoin_tournament` fallback.
- **Impact:** If the insert fails or the tab closes after `deduct_entry_fee` succeeds, the fee is gone with no seat and no refund. No idempotency key → double-click can double-charge or charge-without-seat. `deduct_entry_fee` itself does read-sum-then-insert with no row lock → concurrent calls race.

### P0-6 — Prize pools are never funded or escrowed; winner credit is unfunded
- **Where:** creation `src/pages/TournamentCreateNew.tsx:713` inserts `prize_amount` as a free-text number with no debit. Settlement `supabase_tournament_engine.sql:524-529` (`confirm_match_result`, `SECURITY DEFINER`, `grant execute ... to authenticated`, line 728) credits the winner `v_tournament.prize_amount` PP from nothing.
- **Impact:** Any organizer advertises any prize for free. Whoever confirms the final match triggers an unbacked PP credit. No `entry_fee` pool → prize linkage.

### P0-7 — `/organizers` renders organizer-admin UI outside `RequireAdmin`
- **Where:** `src/App.tsx:199` — top-level `<Route path="/organizers" element={<AdminOrganizers />} />`, duplicated at `/admin/organizers` (`App.tsx:210`, guarded). `AdminOrganizers.tsx` does internal `isAdmin` checks only for the "manage all" view; the organizer-management surface renders for any authenticated user.
- **Impact:** UI exposure; real protection depends entirely on `organizers` / `organizer_members` RLS (`create policy "organizers_manage" ... using (<staff check>)`).

### P0-8 — MODERATOR is treated as full ADMIN
- **Where:** `src/contexts/AuthContext.tsx:208` — `isAdmin: role in (ADMIN, SUPER_ADMIN, MODERATOR)`. `App.tsx` `RequireAdmin` uses `isAdmin`, so moderators reach **every** `/admin/*` route: `users`, `permissions`, `loyalty`, `settings`, `announcements`.
- **DB side:** `is_admin_or_moderator()` (`20260117000001_admin_system_upgrade.sql:313`) also lumps MODERATOR with ADMIN and backs many `*_admin` policies (moderation_cases, incidents, disputes, audit) — acceptable for moderation tables, **not** for role/permission/economy tables.

### P0-9 — Audit log and competitive-result tables are user-writable
- `audit_logs` INSERT: `with check (auth.uid() is not null)` → any user writes audit rows; the audit trail is not trustworthy.
- `br_game_results` INSERT `with check (auth.uid() is not null)` + `bgr_update` for any authenticated user → any user can submit/alter Battle-Royale game results that feed standings → prize settlement.
- `gamercred_scores` `gs_own` `FOR ALL USING (auth.uid() = user_id)` → user sets own ELO / `wins` / `verified_badge`.

### P0-10 — Every `SECURITY DEFINER` function runs without a pinned `search_path`
- **Count:** 54 `SECURITY DEFINER` definitions across the SQL files; **0** contain `SET search_path`.
- **Impact:** `search_path` injection — a caller-controlled `search_path` can shadow unqualified object references inside definer functions. Standard Supabase hardening requires `SET search_path = ''` (or an explicit safe list) + fully-qualified names.

### P0-11 — No payment integration exists
- No `supabase/functions/` directory. "Paystack" appears only in copy (`Home.tsx:61`, `Terms.tsx:57`, `Privacy.tsx:33`, `Wallet.tsx:68/75/80`). No purchase, no webhook, no payout, no reconciliation. `Wallet.tsx` Redeem button is hard-disabled.

### P0-12 — No PulsePoints on-ramp for legitimate users
- The only ways to gain PP today: the P0-1 exploit, a `+10` join trigger (`supabase_extended_migration.sql:254`), and unfunded prize credits (P0-6). `QuickTournamentModal` and paid-join gate on `balance >= entryFee` with no way to legitimately acquire balance.

### Secondary / lower severity
- CSP allows `script-src 'unsafe-inline' 'unsafe-eval'` (`vercel.json`). Tightening needs a Vite nonce/hash strategy.
- `signUp` sets no email-verification gate before sensitive actions; no password-reset UI.
- 98 `as any` casts in `src/` — generated types (`src/types/database.ts`, `src/lib/database.types.ts`) exist but are not used on the Supabase client.
- 50 raw `console.*` calls ship in the production bundle.
- Domain inconsistency: `index.html` OG `pulseplay.app`, `.env.example` `pulseplay.gg`. No `robots.txt` / `sitemap.xml`.
- `setState`-in-effect pattern throughout (128 lint warnings) — a few are correctness-relevant under Strict/concurrent React.
- Dead code: `src/pages/TournamentCreate.tsx` (454 lines) — no route imports it; `/tournaments/create` → `TournamentCreateNew`.

---

## 3. Assessment claims that need correcting / refining

| Prior claim | Correction after code inspection |
|---|---|
| "open ledger INSERT = infinite mint" | Correct **and** there is a *second* path (P0-2): the `pulsepoints_balances` **table** is directly writable via `pp_own FOR ALL`. Both must be closed. |
| "entry-fee bypass on list page" | Correct. Additionally, even the "good" path (`TournamentDetail`) is **non-atomic** (P0-5) — fee and seat are two independent client calls with no idempotency. |
| "RLS broadly on" | RLS is *enabled* on ~50 tables, but the dominant policy shape is `for all/insert using/with check (auth.uid() = <owner col>)` — i.e. "any user may write their own rows" — applied even to financial, audit, and competitive-integrity tables. It is not deny-by-default in any meaningful sense for those tables. |
| "prize distribution exists in SQL … depends on admin confirming results" | `confirm_match_result` is granted to **`authenticated`**, not just admins (`supabase_tournament_engine.sql:728`). Caller-authorization inside the function must be verified/added. |
| "`/organizers` … whether it's exploitable depends on RLS" | Confirmed: the route is unguarded; exposure is real, mitigation is 100% dependent on `organizers`/`organizer_members` RLS which itself needs review. |

---

## 4. Financial-mutation entry-point map (current)

| # | Trigger (client) | Path | Money effect | Problems |
|---|---|---|---|---|
| 1 | Register on list page | `Tournaments.tsx:399` → direct `tournament_participants` insert | none (should charge) | P0-4 |
| 2 | Register on detail page | `TournamentDetail.tsx:979` → `rpc('deduct_entry_fee')` then insert | −`entry_fee` PP (ledger + wallet txn) | P0-5 non-atomic, no idempotency, no escrow credit |
| 3 | Rejoin after withdrawal | `rpc('rejoin_tournament')` (`supabase_missing_rpcs.sql:60`) | re-charge? (needs check) | not audited; likely re-inserts participant, fee handling unclear |
| 4 | Withdraw from tournament | `Tournaments.tsx:434` / `TournamentDetail` → `rpc('withdraw_from_tournament')` (`supabase_v3_tournament_fixes.sql:291`) | +refund to ledger + wallet txn | no partial-refund policy, no window rules, no platform-fee handling |
| 5 | Final match confirmed | `rpc('confirm_match_result')` (`supabase_tournament_engine.sql`) | +`prize_amount` PP to winner (unfunded) | P0-6, callable by `authenticated` |
| 6 | BR game result submitted | `rpc('submit_br_game_result')` + direct `br_game_results` insert | indirect (standings → settlement) | P0-9 user-writable |
| 7 | Join `+10` PP trigger | `trg_award_join_points` (`supabase_extended_migration.sql:263`) | +10 PP per join | unbounded farming if joins are cheap/free |
| 8 | GamerCred award | `rpc('award_gamercred')` | GamerCred only (no cash) | P0-9 `gamercred_scores` also directly writable |
| 9 | Redeem to Paystack | `Wallet.tsx:74` | none — button disabled | P0-11 not built |
| 10 | Buy PulsePoints | — | none — does not exist | P0-11 / P0-12 |
| 11 | Any authenticated client | direct `insert pulsepoints_ledger` / `update pulsepoints_balances` | **arbitrary** | P0-1 / P0-2 |

Every legitimate row in this table must, after remediation, funnel through a single server-authoritative transaction layer (Phase 2) and none of the "direct insert/update" rows may remain reachable by the anon client.

---

## 5. Current data model (as-built, financial + tournament slice)

```
profiles(id, role, is_banned, ...)                         -- role: USER|MODERATOR|ADMIN|SUPER_ADMIN
pulsepoints_ledger(id bigserial, user_id, delta, reason,   -- APPEND-only intent; balance = sum(delta)
                   ref_type, ref_id, balance_after, created_at)
pulsepoints_balances                                        -- ⚠️ defined as BOTH a view AND a table (drift)
tournament_wallet_transactions(id, tournament_id, user_id,  -- human-readable projection; check-constrained type/status
                   type, amount, currency, status, ref_type, ref_id, notes, created_at)
tournaments(id, organizer_id, created_by, game_id, status,  -- status: upcoming|ongoing|completed|cancelled(?)
                   entry_fee int, prize_amount int, prize_pool text, currency,
                   max_players, check_in_open, check_in_close, requires_check_in, ...)
tournament_participants(tournament_id, user_id, status,     -- status: joined|checked_in|eliminated|winner|withdrawn (drifted across files)
                   in_game_username, checked_in_at, ...)
matches / tournament_rounds / tournament_fixtures / tournament_standings / swiss_standings /
tournament_br_standings / br_game_results / br_scoring_configs
disputes / dispute_evidence / match_reports / match_confirmations
leaderboard_entries(tournament_id, user_id, placement, points_earned, gamercred_earned)
gamercred_scores(user_id, score, wins, losses, tournaments_played, verified_badge)
audit_log / audit_logs                                      -- ⚠️ two tables, schema drift (fix migration exists)
outbox_events
organizers / organizer_members / tournament_staff / tournament_admins / global_permissions
```

**No accounts table, no escrow, no payments table, no payouts/withdrawals table, no idempotency/reference-key table, no KYC state, no platform-flags table.** Phase 2 introduces these.

---

## 6. Migration-ordering problems

- **14 root `supabase_*.sql` files** (`supabase_phase1_core_schema.sql`, `supabase_migration.sql`, `supabase_extended_migration.sql`, `supabase_community_migration.sql`, `supabase_trust_migration.sql`, `supabase_tournament_engine.sql`, `supabase_missing_rpcs.sql`, `supabase_storage_and_rpcs.sql`, `supabase_v3_tournament_fixes.sql`, `supabase_v4_launch_readiness.sql`, `supabase_v4_2_permissions.sql`, `supabase_v5_bracket_formats.sql`, `supabase_tournament_reset_audit_phase_a.sql`, `_a2.sql`) — no ordering metadata, applied by hand per README.
- **12 dated `supabase/migrations/*.sql`** — of which 4 are `..._fix_..._schema_drift` / `fix_...recursion` / `fix_..._columns`.
- **Known drift:** `pulsepoints_balances` (view vs table), `audit_log` vs `audit_logs`, `tournament_participants.status` enum values differ between `supabase_trust_migration.sql`, `supabase_v3_tournament_fixes.sql`, and `20260622000001`.
- **Conflicting policies for the same table** applied from different files, last-write-wins, with no single file being authoritative — e.g. `tournaments` INSERT has *"Only admins can insert tournaments"* (early), *"Organizers can create tournaments"* (`v3`), *"Only admins and hosts can create tournaments"* (`v4_launch_readiness`).
- Result: **there is no known-good way to reproduce the production schema from zero.** Phase 6 addresses this without destroying already-applied dated migrations.

### CONFIRMED (Phase 12 static analysis) — `supabase db reset` currently FAILS on a blank DB

Ran a script over `supabase/migrations/*.sql`: **18 core tables are created by NO dated migration** — including `profiles`, `games`, `tournaments`, `tournament_participants`, `matches`, `pulsepoints_ledger`, `tournament_wallet_transactions`, `leaderboard_entries`, `outbox_events`, `audit_logs`, `posts`, `announcements`, `clubs`, `organizers`, `organizer_members`, `global_permissions`, `tournament_rounds`, `match_confirmations`.

They live only in the 14 root `supabase_*.sql` scripts. `20260117000001_admin_system_upgrade.sql` `ALTER`s `profiles`, so a clean `supabase db reset` errors on the first dated migration. **The migration chain is not reproducible from zero (STEP 2 = FAILED).**

Fix requires a schema-only `pg_dump` of production (not available in this environment). `scripts/build-baseline-migration.sh` automates generating `00000000000001_baseline_schema.sql` from a read-only prod connection; the team must run it, review, and validate with a double `supabase db reset` + `supabase test db` on a scratch project. **State: `BLOCKED — ENVIRONMENT`.**

---

## 7. Uncommitted / untracked files to preserve

Working tree at program start:
- Staged: `.gitattributes` (line-ending normalization added earlier this session — keep).
- Untracked (decide in Phase 11, do not delete now): `.claude/launch.json`, `supabase/.temp/`, `supabase_tournament_reset_audit_phase_a.sql`, `supabase_tournament_reset_audit_phase_a2.sql`.
- The earlier CRLF→LF normalization already touched all tracked files on disk; `git` shows them clean (content-identical). No unrelated user edits are pending.

---

## 8. Containment shipped in Phase 0

1. **`supabase/migrations/20260904000000_platform_kill_switch.sql`** — new `public.platform_flags` table (deny-by-default writes, admin-only), seeded with **all real-money capabilities OFF**:
   - `real_money_enabled = false`
   - `pp_purchase_enabled = false`
   - `pp_redemption_enabled = false`
   - `paid_registration_enabled = false`
   - `payout_processing_enabled = false`
   Plus `public.platform_flag(text) → boolean` (`SECURITY DEFINER`, `SET search_path = ''`, granted to `anon, authenticated`) for server-side checks, and `public.set_platform_flag(text, boolean)` (SUPER_ADMIN only) for the admin toggle. **This migration is authored, not applied** — the team runs it first, in a disposable env, per Phase 6 tooling.
2. **`src/lib/killSwitch.ts`** — `getPlatformFlag(key)` + `usePlatformFlag(key)` client helper (advisory only; the authoritative check is server-side inside every financial RPC / Edge Function once Phases 1–5 land).
3. Client entry points for paid registration / purchase / redemption now consult `usePlatformFlag` and render a disabled "temporarily unavailable" state when the flag is off. Free / play-money tournament flows are unaffected.

> **Ledger integrity review required.** If P0-1 / P0-2 policies were ever deployed to the production database (the README's manual apply flow suggests `supabase_extended_migration.sql` and `20260622000001_tournament_system.sql` were both run), then **existing PulsePoints balances cannot be trusted**. Before enabling any redemption: export `pulsepoints_ledger`, flag entries whose `reason`/`ref_type` do not correspond to a system event (join `+10`, `deduct_entry_fee`, `withdraw_from_tournament`, `confirm_match_result`), and reconcile. Track as a launch-blocking ops task (`docs/runbooks/ledger-reconciliation.md`, Phase 9).

---

## 9. Go/No-Go at end of Phase 0

| Gate | State |
|---|---|
| Real-money features reachable by users | **NO** (kill switch, default-off) once the Phase 0 migration is applied |
| Can a user mint / overwrite balance | **YES until Phase 1 migration is applied** — P0-1, P0-2 still open in the live DB |
| Safe for closed beta / play-money demo | Yes, **after** applying `20260904000000_platform_kill_switch.sql` and disabling paid tournaments |
| Safe for real money | **NO** — blocked on Phases 1–10 + external compliance sign-off |

**Recommendation:** apply the Phase 0 kill-switch migration to production immediately (it only adds a table + two functions, no destructive change), set all flags off, and disable paid tournament creation in the admin UI until Phase 1 lands.
