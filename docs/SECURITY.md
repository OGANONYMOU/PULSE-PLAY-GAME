# Security model & hardening migration

## Threat model
The browser holds only the Supabase **anon key**, so every table is directly
reachable by any visitor. Row Level Security (RLS), column privileges and function
grants are therefore the *only* security boundary. UI checks (`RequireAdmin`,
`hasPermission`) are conveniences, not controls.

## What `20261126000001_security_hardening.sql` enforces
| Area | Rule |
|---|---|
| `profiles` | Users edit only profile fields. `role`, ban/mute/suspend flags, counters, email are guarded by a trigger. Only a SUPER_ADMIN changes roles; moderators can't touch admins. |
| PII | `email`, `phone`, `first_name`, `last_name` are not selectable by `anon`/`authenticated`. Owner reads them via `my_profile`; staff via `admin_profiles`. New columns are private by default. |
| Money / cred | No client INSERT/UPDATE/DELETE on `pulsepoints_ledger`, `tournament_wallet_transactions`, `gamercred_*`, `leaderboard_entries`. |
| Joining | `join_tournament()` validates window, capacity, ban status, charges the fee under a per-user advisory lock, and registers — atomically. Client writes to `tournament_participants` are removed; `rejoin_tournament()` delegates so withdraw→rejoin can't skip the fee. |
| Clips | `likes_count` etc. are trigger-derived and not client-writable. |
| `award_gamercred` | Self only; server-defined points; whitelisted events; 100/day cap. |
| Notifications | Only staff can insert directly; `create_notification()` allows self or staff. |
| `advance_match_winner*` | Wrapped: staff / `matches.resolve` / host only, and the winner must be a player in the match. |
| Functions | `REVOKE … FROM PUBLIC, anon, authenticated` on every public function, then an explicit allowlist. All `SECURITY DEFINER` functions get a pinned `search_path`. |
| Realtime | `profiles` removed from the realtime publication. |

## Applying it
1. **Back up** (Supabase → Database → Backups) or `supabase db dump`.
2. Review the diff of grants: run the queries in `supabase/tests/audit.sql` before and after.
3. `supabase db push` (or paste the file into the SQL editor). It is idempotent.
4. Deploy the frontend **in the same release** — the old client reads `profiles.*`, calls
   `deduct_entry_fee` and `increment_clip_likes`, all of which are intentionally gone.
5. Bootstrap the first SUPER_ADMIN in the SQL editor (it bypasses the guard):
   `update public.profiles set role = 'SUPER_ADMIN' where email = '…';`
6. Smoke test: sign in, edit profile, join a free and a paid tournament, withdraw, admin ban.

## Rollback
The migration only adds/replaces guards. To roll back, restore the backup taken in step 1;
do not try to re-grant `SELECT` on `profiles` PII columns.

## Testing
`npm run test:db` runs an in-memory Postgres (PGlite): it reproduces each exploit against the
pre-hardening schema, applies the migration twice, then asserts the exploits are blocked and
the legitimate flows still work.

## Known follow-ups
- Replace `supabase/legacy/` with a real baseline dumped from production.
- The XP/level system (`xp_events`, `profiles.xp`, `profiles.level`) has no migration in the repo.
- Storage bucket policies (`avatars`, `banners`, `clips`, `match-proofs`) need a dedicated review.
- Prize funding / payout: there is no server-side prize payout or Paystack integration.
- Rate limiting and CAPTCHA belong in Supabase Auth settings, not in this repo.
