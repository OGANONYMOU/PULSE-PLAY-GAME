-- Defense-in-depth: revoke default Supabase `anon` and excess `authenticated`
-- table/column privileges on private Phase 1-5 tables so RLS is backed by
-- explicit GRANT/REVOKE boundaries.
begin;

-- 1. No anonymous access whatsoever to private rooms, redemptions, invites, or webhook secrets
revoke all on public.match_room_messages  from anon;
revoke all on public.reward_redemptions   from anon;
revoke all on public.organizer_webhooks   from anon;
revoke all on public.team_invites         from anon;
revoke all on public.team_invite_members  from anon;

-- 2. Enforce append-only / RPC-only mutation boundaries at the privilege layer
revoke update, delete on public.match_room_messages from authenticated;
revoke insert, update, delete on public.reward_redemptions  from authenticated;
revoke insert, update, delete on public.team_invite_members from authenticated;

commit;
