-- ════════════════════════════════════════════════════════════════════════════
-- PulsePlay — Security hardening (pre-launch)
--
-- Fixes, in order:
--   §0  Role helper functions (stable, search_path pinned)
--   §1  profiles: stop privilege escalation, stop PII leaking to anon/clients
--   §2  Money & reputation tables: no client-side writes (ledger, wallet, cred)
--   §3  Atomic server-side join_tournament (fee + capacity + registration);
--       remove client INSERT/UPDATE/DELETE on tournament_participants
--   §4  Clip counters: server-maintained, not client-editable
--   §5  award_gamercred: self-only, server-defined points, capped
--   §6  Notifications / warnings: no spam, staff-only moderation
--   §7  advance_match_winner: staff/host only, winner must be a player
--   §8  Function grants: revoke PUBLIC/anon, explicit allowlist; pin search_path
--   §9  Realtime: stop broadcasting profiles (contains PII)
--
-- Idempotent and defensive: every object is guarded because the live schema
-- predates a single source of truth (see docs/SECURITY.md).
-- ════════════════════════════════════════════════════════════════════════════

-- ── §0  Helpers ──────────────────────────────────────────────────────────────
create or replace function public.auth_role()
returns text language sql stable security definer
set search_path = public, extensions, pg_temp as $$
  select coalesce((select role from public.profiles where id = auth.uid()), 'USER')
$$;

create or replace function public.is_staff()
returns boolean language sql stable security definer
set search_path = public, extensions, pg_temp as $$
  select public.auth_role() in ('ADMIN', 'SUPER_ADMIN', 'MODERATOR')
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer
set search_path = public, extensions, pg_temp as $$
  select public.auth_role() in ('ADMIN', 'SUPER_ADMIN')
$$;

-- ── §1  profiles ─────────────────────────────────────────────────────────────
-- 1a. Column guard. Applies only to API callers (anon/authenticated); definer
--     functions, service_role and the SQL editor run as other roles and pass.
create or replace function public.guard_profile_write()
returns trigger language plpgsql
set search_path = public, extensions, pg_temp as $$
declare
  self_keys constant text[] := array[
    'username','first_name','last_name','phone','avatar_url','banner_url','bio',
    'discord_username','twitter_username','region','last_active','updated_at'];
  mod_keys constant text[] := array[
    'is_banned','ban_reason','is_muted','mute_reason','muted_until',
    'is_suspended','suspension_reason','suspended_until','verified'];
  v_caller text;
  v_uid    uuid := auth.uid();
  old_j    jsonb;
  new_j    jsonb;
  k        text;
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    -- A client may only ever create its own, unprivileged profile row.
    if v_uid is null or new.id <> v_uid then
      raise exception 'cannot create a profile for another user' using errcode = '42501';
    end if;
    new.role := 'USER';
    new.is_banned := false;
    return new;
  end if;

  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  v_caller := public.auth_role();
  old_j := to_jsonb(old);
  new_j := to_jsonb(new);

  for k in select key from jsonb_each(new_j) where old_j -> key is distinct from new_j -> key
  loop
    if k = 'id' then
      raise exception 'profile id is immutable' using errcode = '42501';

    elsif k = 'role' then
      -- Only a SUPER_ADMIN may change roles (matches the admin UI), never one's own.
      if v_caller <> 'SUPER_ADMIN' or old.id = v_uid then
        raise exception 'insufficient privilege to change role' using errcode = '42501';
      end if;

    elsif k = any (self_keys) then
      if old.id <> v_uid and v_caller not in ('ADMIN', 'SUPER_ADMIN', 'MODERATOR') then
        raise exception 'cannot edit another user''s profile' using errcode = '42501';
      end if;

    elsif k = any (mod_keys) then
      -- Moderation fields: staff only, never on yourself, never on a higher rank.
      if v_caller not in ('ADMIN', 'SUPER_ADMIN', 'MODERATOR') or old.id = v_uid then
        raise exception 'insufficient privilege to change %', k using errcode = '42501';
      end if;
      if old.role = 'SUPER_ADMIN' and v_caller <> 'SUPER_ADMIN' then
        raise exception 'cannot moderate a super admin' using errcode = '42501';
      end if;
      if old.role in ('ADMIN', 'SUPER_ADMIN') and v_caller = 'MODERATOR' then
        raise exception 'moderators cannot moderate admins' using errcode = '42501';
      end if;

    else
      -- email, counters, scores, xp … maintained by the server. Admin-only escape hatch.
      if v_caller not in ('ADMIN', 'SUPER_ADMIN') or old.id = v_uid then
        raise exception 'column % is read-only', k using errcode = '42501';
      end if;
    end if;
  end loop;

  return new;
end;
$$;

drop trigger if exists trg_guard_profile_write on public.profiles;
create trigger trg_guard_profile_write
  before insert or update on public.profiles
  for each row execute function public.guard_profile_write();

-- 1b. Policies: split self vs staff, scope to `authenticated`, add WITH CHECK.
drop policy if exists "Users can update own profile"                       on public.profiles;
drop policy if exists "Users can update own profile and admins can update any" on public.profiles;
drop policy if exists "Users can insert own profile"                       on public.profiles;
drop policy if exists profiles_update_self  on public.profiles;
drop policy if exists profiles_update_staff on public.profiles;
drop policy if exists profiles_insert_self  on public.profiles;

create policy profiles_update_self on public.profiles
  for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy profiles_update_staff on public.profiles
  for update to authenticated
  using (public.is_staff()) with check (public.is_staff());

create policy profiles_insert_self on public.profiles
  for insert to authenticated
  with check (id = auth.uid());

revoke insert, update, delete, truncate on public.profiles from anon;
revoke delete, truncate on public.profiles from authenticated;

-- 1c. PII. RLS cannot hide columns, so use column privileges. Everything except
--     the private list stays publicly readable (usernames, avatars, stats).
--     New columns are NOT readable by default — secure by default.
do $$
declare
  private_cols constant text[] := array['email', 'phone', 'first_name', 'last_name'];
  v_cols text;
begin
  revoke select on public.profiles from anon, authenticated;
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position)
    into v_cols
    from information_schema.columns
   where table_schema = 'public' and table_name = 'profiles'
     and column_name <> all (private_cols);
  execute format('grant select (%s) on public.profiles to anon, authenticated', v_cols);
end $$;

-- 1d. Full-row access for the owner and for staff goes through definer views
--     (the filter is the access control — do not remove it).
create or replace view public.my_profile as
  select * from public.profiles where id = auth.uid();

create or replace view public.admin_profiles as
  select * from public.profiles where public.is_staff();

revoke all on public.my_profile, public.admin_profiles from public, anon, authenticated;
grant select on public.my_profile to authenticated;
grant select on public.admin_profiles to authenticated;

-- ── §2  Money & reputation tables: server writes only ────────────────────────
do $$
declare
  t text;
  p record;
begin
  foreach t in array array['pulsepoints_ledger', 'tournament_wallet_transactions',
                           'gamercred_scores', 'gamercred_events', 'leaderboard_entries']
  loop
    if to_regclass('public.' || t) is null
       or (select relkind from pg_class where oid = to_regclass('public.' || t)) <> 'r' then
      continue;
    end if;
    -- drop every client-facing write policy on the table
    for p in select policyname from pg_policies
              where schemaname = 'public' and tablename = t and cmd in ('INSERT', 'UPDATE', 'DELETE')
    loop
      execute format('drop policy %I on public.%I', p.policyname, t);
    end loop;
    execute format('revoke insert, update, delete, truncate on public.%I from anon, authenticated', t);
  end loop;

  -- pulsepoints_balances is a view in some deployments and a table in others.
  if to_regclass('public.pulsepoints_balances') is not null then
    execute 'revoke insert, update, delete, truncate on public.pulsepoints_balances from anon, authenticated';
  end if;
end $$;

-- ── §3  Server-side join (fee, capacity, registration window — atomically) ───
drop function if exists public.deduct_entry_fee(uuid, uuid);

create or replace function public._charge_entry_fee(p_user uuid, p_tournament uuid, p_fee int, p_name text)
returns void language plpgsql security definer
set search_path = public, extensions, pg_temp as $$
declare
  v_balance int;
begin
  if p_fee is null or p_fee <= 0 then return; end if;

  -- Serialise all balance changes for this user (prevents double-spend races).
  perform pg_advisory_xact_lock(hashtextextended('pp:' || p_user::text, 0));

  select coalesce(sum(delta), 0) into v_balance
    from public.pulsepoints_ledger where user_id = p_user;

  if v_balance < p_fee then
    raise exception 'Insufficient PulsePoints (have %, need %)', v_balance, p_fee
      using errcode = 'P0001';
  end if;

  insert into public.pulsepoints_ledger (user_id, delta, reason, ref_type, ref_id, balance_after)
  values (p_user, -p_fee, 'Entry fee: ' || coalesce(p_name, 'tournament'),
          'tournament_entry', p_tournament, v_balance - p_fee);

  insert into public.tournament_wallet_transactions
    (tournament_id, user_id, type, amount, currency, status, ref_type, ref_id)
  values (p_tournament, p_user, 'entry_fee', p_fee, 'PulsePoints', 'completed', 'tournament', p_tournament);
end;
$$;

create or replace function public.join_tournament(
  p_tournament_id    uuid,
  p_in_game_username text default null
) returns jsonb language plpgsql security definer
set search_path = public, extensions, pg_temp as $$
declare
  v_uid  uuid := auth.uid();
  v_t    public.tournaments%rowtype;
  v_p    public.tournament_participants%rowtype;
  v_ign  text := nullif(btrim(p_in_game_username), '');
  v_prof record;
  v_had_row boolean;
begin
  if v_uid is null then raise exception 'Not authenticated' using errcode = '42501'; end if;
  if v_ign is not null and char_length(v_ign) > 64 then
    raise exception 'In-game username is too long';
  end if;

  select is_banned, is_suspended into v_prof from public.profiles where id = v_uid;
  if not found then raise exception 'Profile not found'; end if;
  if coalesce(v_prof.is_banned, false) or coalesce(v_prof.is_suspended, false) then
    raise exception 'Your account cannot join tournaments right now';
  end if;

  -- Lock the tournament row so capacity checks are race-free.
  select * into v_t from public.tournaments where id = p_tournament_id for update;
  if not found then raise exception 'Tournament not found'; end if;
  if v_t.status <> 'upcoming' then raise exception 'Tournament is no longer open for registration'; end if;
  if v_t.registration_closes is not null and now() > v_t.registration_closes then
    raise exception 'Registration has closed';
  end if;
  if coalesce(v_t.bracket_generated, false) then
    raise exception 'Registration is closed — the bracket has been generated';
  end if;
  if v_t.current_players >= v_t.max_players then raise exception 'Tournament is full'; end if;

  select * into v_p from public.tournament_participants
   where tournament_id = p_tournament_id and user_id = v_uid for update;
  v_had_row := found;   -- PERFORM below would reset FOUND

  if v_had_row and v_p.status <> 'withdrawn' then
    raise exception 'Already registered';
  end if;

  perform public._charge_entry_fee(v_uid, v_t.id, coalesce(v_t.entry_fee, 0), v_t.name);

  if v_had_row then
    update public.tournament_participants
       set status = 'joined', in_game_username = coalesce(v_ign, in_game_username),
           checked_in_at = null
     where id = v_p.id;
  else
    insert into public.tournament_participants (tournament_id, user_id, in_game_username, status)
    values (p_tournament_id, v_uid, v_ign, 'joined');
  end if;

  update public.tournaments set current_players = current_players + 1 where id = p_tournament_id;

  return jsonb_build_object('tournament_id', p_tournament_id, 'charged', coalesce(v_t.entry_fee, 0));
end;
$$;

-- Legacy entry point: delegate so a withdraw → rejoin can no longer skip the fee.
drop function if exists public.rejoin_tournament(uuid, text);
create or replace function public.rejoin_tournament(p_tournament_id uuid, p_in_game_username text default null)
returns jsonb language sql security definer
set search_path = public, extensions, pg_temp as $$
  select public.join_tournament(p_tournament_id, p_in_game_username)
$$;

-- Clients no longer insert / update / delete participation rows directly.
-- (Staff/host policies on this table are left untouched.)
do $$
declare p text;
begin
  if to_regclass('public.tournament_participants') is null then return; end if;
  foreach p in array array['Users can join tournaments', 'Users can leave tournaments',
                           'Users can update own participation'] loop
    execute format('drop policy if exists %I on public.tournament_participants', p);
  end loop;
end $$;

-- ── §4  Clip counters ────────────────────────────────────────────────────────
do $$
begin
  if to_regclass('public.clips') is null or to_regclass('public.clip_interactions') is null then
    return;
  end if;

  create or replace function public.guard_clip_write()
  returns trigger language plpgsql set search_path = public, extensions, pg_temp as $f$
  declare
    protected constant text[] := array['id','user_id','likes_count','comments_count','views_count',
                                       'shares_count','created_at','object_key'];
    k text;
  begin
    if current_user not in ('anon', 'authenticated') or public.is_staff() then return new; end if;
    for k in select key from jsonb_each(to_jsonb(new))
              where to_jsonb(old) -> key is distinct from to_jsonb(new) -> key
    loop
      if k = any (protected) then
        raise exception 'column % is read-only', k using errcode = '42501';
      end if;
    end loop;
    return new;
  end $f$;

  drop trigger if exists trg_guard_clip_write on public.clips;
  create trigger trg_guard_clip_write before update on public.clips
    for each row execute function public.guard_clip_write();

  -- likes_count is derived from clip_interactions, never trusted from the client.
  create or replace function public.sync_clip_like_count()
  returns trigger language plpgsql security definer
  set search_path = public, extensions, pg_temp as $f$
  declare v_clip uuid := coalesce(new.clip_id, old.clip_id);
  begin
    update public.clips
       set likes_count = (select count(*) from public.clip_interactions
                           where clip_id = v_clip and type = 'like')
     where id = v_clip;
    return null;
  end $f$;

  drop trigger if exists trg_sync_clip_like_count on public.clip_interactions;
  create trigger trg_sync_clip_like_count
    after insert or delete on public.clip_interactions
    for each row execute function public.sync_clip_like_count();
end $$;

drop function if exists public.increment_clip_likes(uuid, integer);

-- ── §5  award_gamercred: self-only, server-defined points, daily cap ─────────
drop function if exists public.award_gamercred(uuid, text, integer, jsonb);

create or replace function public.award_gamercred(
  p_user_id uuid,
  p_event   text,
  p_points  integer default 0,      -- ignored: kept for client compatibility
  p_meta    jsonb   default '{}'
) returns void language plpgsql security definer
set search_path = public, extensions, pg_temp as $$
declare
  v_uid    uuid := auth.uid();
  v_points int;
  v_today  int;
  -- Events a client may claim for itself. Outcome events (tournament_won,
  -- match_won, dispute_won, account_verified …) must be awarded by the server.
  v_table constant jsonb := '{
    "clip_uploaded":15, "tournament_joined":10, "post_created":5, "comment_posted":3,
    "daily_login":5, "profile_completed":30, "followed_game":5, "first_tournament":25}';
  c_daily_cap constant int := 100;
begin
  if v_uid is null or p_user_id is distinct from v_uid then
    raise exception 'can only award GamerCred to yourself' using errcode = '42501';
  end if;
  if not (v_table ? p_event) then
    raise exception 'event % cannot be claimed by the client', p_event using errcode = '42501';
  end if;
  v_points := (v_table ->> p_event)::int;

  -- one-shot events
  if p_event in ('daily_login', 'profile_completed', 'first_tournament') then
    if exists (select 1 from public.gamercred_events
                where user_id = v_uid and event_type = p_event
                  and (p_event <> 'daily_login' or created_at > now() - interval '20 hours')) then
      return;
    end if;
  end if;

  select coalesce(sum(points), 0) into v_today from public.gamercred_events
   where user_id = v_uid and created_at > now() - interval '24 hours';
  if v_today + v_points > c_daily_cap then return; end if;

  insert into public.gamercred_events (user_id, event_type, points, meta)
  values (v_uid, p_event, v_points, coalesce(p_meta, '{}'));

  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'profiles' and column_name = 'gamercred_score') then
    update public.profiles set gamercred_score = greatest(0, gamercred_score + v_points) where id = v_uid;
  end if;
end;
$$;

-- ── §6  Notifications & warnings ─────────────────────────────────────────────
do $$
declare p record;
begin
  if to_regclass('public.notifications') is null then return; end if;
  for p in select policyname from pg_policies
            where schemaname = 'public' and tablename = 'notifications' and cmd = 'INSERT'
  loop
    execute format('drop policy %I on public.notifications', p.policyname);
  end loop;
  create policy notifications_insert_staff on public.notifications
    for insert to authenticated with check (public.is_staff());
  revoke insert on public.notifications from anon;
end $$;

drop function if exists public.create_notification(uuid, text, text, text, text);
create or replace function public.create_notification(
  user_id uuid, type text, title text, message text default null, link text default null
) returns void language plpgsql security definer
set search_path = public, extensions, pg_temp as $$
declare
  v_cols text[];
  v_msg  text;
begin
  -- Only staff may notify other users; anyone may notify themselves.
  if auth.uid() is null or (create_notification.user_id <> auth.uid() and not public.is_staff()) then
    raise exception 'not allowed to notify this user' using errcode = '42501';
  end if;

  -- The notifications table exists in two shapes (message|body, with|without link).
  select array_agg(column_name::text) into v_cols from information_schema.columns
   where table_schema = 'public' and table_name = 'notifications';
  v_msg := case when 'message' = any (v_cols) then 'message'
                when 'body'    = any (v_cols) then 'body' end;

  execute format(
    'insert into public.notifications (user_id, type, title%s%s) values ($1, $2, $3%s%s)',
    case when v_msg is not null then ', ' || quote_ident(v_msg) else '' end,
    case when 'link' = any (v_cols) then ', link' else '' end,
    case when v_msg is not null then ', $4' else '' end,
    case when 'link' = any (v_cols) then ', $5' else '' end)
  using create_notification.user_id, left(create_notification.type, 64),
        left(create_notification.title, 200), left(coalesce(create_notification.message, ''), 2000),
        left(create_notification.link, 500);
end;
$$;

do $$
begin
  if to_regprocedure('public.add_user_warning(uuid,text,text)') is not null
     and to_regprocedure('public._add_user_warning_unchecked(uuid,text,text)') is null then
    alter function public.add_user_warning(uuid, text, text) rename to _add_user_warning_unchecked;
    create function public.add_user_warning(user_id uuid, reason text, source text default 'manual')
    returns void language plpgsql security definer
    set search_path = public, extensions, pg_temp as $f$
    begin
      if not public.is_staff() then
        raise exception 'staff only' using errcode = '42501';
      end if;
      perform public._add_user_warning_unchecked(user_id, reason, source);
    end $f$;
    revoke all on function public._add_user_warning_unchecked(uuid, text, text) from public, anon, authenticated;
  end if;
end $$;

-- ── §7  advance_match_winner: staff / host only; winner must be a player ─────
do $$
declare v_def text;
begin
  -- Wrap whatever is deployed (single-elim and double-elim) rather than re-implementing it.
  for v_def in select unnest(array['advance_match_winner', 'advance_match_winner_double_elim']) loop
    if to_regprocedure('public.' || v_def || '(uuid,uuid)') is not null
       and to_regprocedure('public._' || v_def || '_unchecked(uuid,uuid)') is null then
      execute format('alter function public.%I(uuid, uuid) rename to %I', v_def, '_' || v_def || '_unchecked');
      execute format($f$
        create function public.%1$I(p_match_id uuid, p_winner_id uuid)
        returns void language plpgsql security definer
        set search_path = public, extensions, pg_temp as $b$
        declare m record; v_ok boolean;
        begin
          select player1_id, player2_id, tournament_id into m from public.matches where id = p_match_id;
          if not found then raise exception 'Match not found'; end if;
          if p_winner_id is distinct from m.player1_id and p_winner_id is distinct from m.player2_id then
            raise exception 'Winner must be one of the match players';
          end if;
          v_ok := public.is_staff()
               or coalesce(public.has_global_permission(auth.uid(), 'matches.resolve'), false)
               or exists (select 1 from public.tournaments t where t.id = m.tournament_id and t.created_by = auth.uid());
          if not v_ok then
            raise exception 'Only staff or the tournament host can set a match result' using errcode = '42501';
          end if;
          perform public.%2$I(p_match_id, p_winner_id);
        end $b$;
      $f$, v_def, '_' || v_def || '_unchecked');
      execute format('revoke all on function public.%I(uuid, uuid) from public, anon, authenticated', '_' || v_def || '_unchecked');
    end if;
  end loop;
end $$;

-- ── §8  Function privileges: deny by default, explicit allowlist ─────────────
do $$
declare
  f record;
  -- callable by signed-in users (each enforces its own authorisation)
  c_authenticated constant text[] := array[
    'add_user_warning','advance_match_winner','advance_match_winner_double_elim','advance_swiss_round',
    'append_case_history','auto_expire_tournaments','award_gamercred','can_host_for_organizer',
    'confirm_match_result','create_notification','generate_bracket','generate_bracket_double_elim',
    'generate_fixtures_auto','generate_group_stage_fixtures','generate_knockout_from_groups',
    'generate_round_robin_fixtures','generate_swiss_round1','get_my_tournament_role',
    'get_tournament_role','has_global_permission','increment_case_notes','is_admin',
    'is_admin_or_moderator','is_staff','auth_role','join_tournament','record_br_result',
    'record_fixture_result','record_offense','rejoin_tournament','submit_br_game_result',
    'tournament_check_in','upsert_br_scoring_config','upsert_room_code','withdraw_from_tournament'];
  -- also callable while signed out (RLS helpers + public stats)
  c_anon constant text[] := array[
    'auth_role','is_admin','is_staff','is_admin_or_moderator','has_global_permission',
    'can_host_for_organizer','get_tournament_role','get_my_tournament_role',
    'get_community_stats','auto_expire_tournaments'];
begin
  for f in
    select p.oid, p.proname, pg_get_function_identity_arguments(p.oid) as args, p.prosecdef
      from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('revoke all on function public.%I(%s) from public, anon, authenticated', f.proname, f.args);
    execute format('grant execute on function public.%I(%s) to service_role', f.proname, f.args);
    if f.proname = any (c_authenticated) then
      execute format('grant execute on function public.%I(%s) to authenticated', f.proname, f.args);
    end if;
    if f.proname = any (c_anon) then
      execute format('grant execute on function public.%I(%s) to anon', f.proname, f.args);
    end if;
    if f.prosecdef then
      execute format('alter function public.%I(%s) set search_path = public, extensions, pg_temp', f.proname, f.args);
    end if;
  end loop;

  -- Functions created from now on must opt in to API access.
  alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
end $$;

-- ── §9  Realtime must not broadcast profiles (email/phone) ───────────────────
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and exists (select 1 from pg_publication_tables
                  where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'profiles') then
    alter publication supabase_realtime drop table public.profiles;
  end if;
end $$;
