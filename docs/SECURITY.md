# Security model & hardening migration

## Threat model
The browser holds only the Supabase **anon key**, so every table is directly
reachable by any visitor. Row Level Security (RLS), column privileges and function
grants are therefore the *only* security boundary. UI checks (`RequireAdmin`,
`hasPermission`) are conveniences, not controls.

## What `20261126000001_security_hardening.sql` enforces (access control)
| Area | Rule |
|---|---|
| `profiles` | Users edit only profile fields. `role`, ban/mute/suspend flags, counters, email are guarded by a trigger. Only a SUPER_ADMIN changes roles; moderators can't touch admins. |
| PII | `email`, `phone`, `first_name`, `last_name` are not selectable by `anon`/`authenticated`. Owner reads them via `my_profile`; staff via `admin_profiles`. New columns are private by default. |
| Money / cred | No client INSERT/UPDATE/DELETE on `pulsepoints_ledger`, `tournament_wallet_transactions`, `gamercred_*`, `leaderboard_entries`. |
| Joining | `join_tournament()` validates window, capacity, ban status, charges the fee under a per-user advisory lock, and registers — atomically. Client writes to `tournament_participants` are removed; `rejoin_tournament()` delegates so withdraw→rejoin can't skip the fee. |
| Clips | `likes_count` and `comments_count` are trigger-derived and not client-writable. |
| `award_gamercred` | Self only; server-defined points; whitelisted events; 100/day cap; returns `{xp, level, leveled_up, …}` and updates `profiles.xp/level` and `xp_events` when those exist. |
| Notifications | Only staff can insert directly. `create_notification()` allows self, staff, or someone you share a tournament with (e.g. dispute notices), max 10/hour. |
| `advance_match_winner*` | Internal only (no API EXECUTE). Players advance matches through `confirm_match_result`; staff/host use `admin_advance_match_winner*`, which checks authority and that the winner is a player in the match. |
| `withdraw_from_tournament` | Rewritten on the ledger: refunds exactly what the user paid (never more), walkovers after the bracket exists. |
| `admin_delete_user` | SUPER_ADMIN-only; clients can no longer `DELETE` from `profiles`. |
| Functions | `REVOKE … FROM PUBLIC, anon, authenticated` on every public function, then an explicit allowlist. All `SECURITY DEFINER` functions get a pinned `search_path`. |
| Realtime | `profiles` removed from the realtime publication. |

## What `20261126000002_storage_and_economy_integrity.sql` enforces
| Area | Rule |
|---|---|
| Storage uploads | `avatars`/`banners`/`clips` writes only into `<your uid>/…`. Previously any signed-in user could write anywhere in the bucket. |
| Dispute evidence | `match-proofs` is private. Upload only as `<kind>/<ref>/<your uid>-…`; readable by the uploader, the match's players, the tournament host and staff (`can_view_proof`). The client no longer falls back to the public `avatars` bucket and stores `proof:<path>` references that are signed on demand. |
| Community prizes | Non-staff tournaments cannot set a prize above `entry_fee × max_players`; creator and `current_players` can't be forged; entry fee / prize / currency freeze once anyone registers. |
| Ledger guard | A `BEFORE INSERT` trigger clamps prize payouts to fees actually collected (sponsored staff tournaments exempt) and refunds to what the user paid. Defence in depth against payout-function bugs. |
| Join bonus | No +10 PP for joining your own tournament; max 5 bonuses per 24h. |

Residual risk: colluding alt accounts can still farm the capped join bonus; add email/phone
verification or per-device limits if that appears in the data.

## Applying it
1. **Back up** (Supabase → Database → Backups) or `supabase db dump`.
2. Review the diff of grants: run the queries in `supabase/tests/audit.sql` before and after.
3. `supabase db push` (or paste both migration files, in order, into the SQL editor). They are idempotent.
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
- Existing dispute evidence already uploaded to the public `avatars` bucket (`fixture-proofs/`, `br-proofs/`, `match-proofs/`, `evidence/`) remains public; move or delete it after applying the migration.
- The `clips` bucket is public by design (shareable content); unpublishing a clip does not revoke its direct URL.
- Prize funding / payout: there is no server-side prize payout or Paystack integration.
- Rate limiting and CAPTCHA belong in Supabase Auth settings, not in this repo.
