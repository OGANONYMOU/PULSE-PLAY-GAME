-- ════════════════════════════════════════════════════════════════════════════
-- PulsePlay — Storage access control + economy integrity (pre-launch)
--
--   §1  Storage: uploads confined to the uploader's own folder; dispute evidence
--       (private bucket) readable only by uploader, match participants, host, staff
--   §2  Tournaments: community prize pools can't exceed the entry fees they collect;
--       economic fields freeze once players register; counters/creator not forgeable
--   §3  Ledger guard: prize payouts and refunds are clamped to money actually
--       collected, so a buggy or abused payout function can't mint PulsePoints
--   §4  Join bonus: not for your own tournaments, capped per day
--
-- Idempotent. Depends on 20261126000001_security_hardening.sql (is_staff()).
-- ════════════════════════════════════════════════════════════════════════════

-- ── §1  Storage ──────────────────────────────────────────────────────────────
create or replace function public.can_view_proof(p_path text)
returns boolean language plpgsql stable security definer
set search_path = public, extensions, pg_temp as $$
declare
  v_uid  uuid := auth.uid();
  parts  text[] := string_to_array(p_path, '/');
  v_kind text := parts[1];
  v_ref  text := parts[2];
  v_file text := parts[array_length(parts, 1)];
begin
  if v_uid is null then return false; end if;
  if public.is_staff() then return true; end if;
  if v_file like v_uid::text || '-%' then return true; end if;          -- the uploader

  if v_kind = 'proofs' then                                              -- proofs/<match_id>/…
    return exists (
      select 1 from public.matches m
        left join public.tournaments t on t.id = m.tournament_id
       where m.id::text = v_ref
         and (v_uid in (m.player1_id, m.player2_id) or t.created_by = v_uid));

  elsif v_kind = 'br-proofs' then                                        -- br-proofs/<tournament_id>/…
    return exists (
      select 1 from public.tournaments t
       where t.id::text = v_ref
         and (t.created_by = v_uid
              or exists (select 1 from public.tournament_participants p
                          where p.tournament_id = t.id and p.user_id = v_uid)));

  elsif v_kind = 'fixtures' and to_regclass('public.tournament_fixtures') is not null then
    return exists (                                                      -- fixtures/<fixture_id>/…
      select 1 from public.tournament_fixtures f
        join public.tournaments t on t.id = f.tournament_id
       where f.id::text = v_ref
         and (t.created_by = v_uid
              or v_uid in (f.home_participant_id, f.away_participant_id)));   -- these columns hold user ids
  end if;
  return false;                                                          -- e.g. evidence/… is staff-only
end;
$$;
revoke all on function public.can_view_proof(text) from public, anon;
grant execute on function public.can_view_proof(text) to authenticated, service_role;

-- The private evidence bucket. Without it every proof upload fails ("bucket not found"): production only has
-- `avatars` and `clips`. Private (never public), images only, 10 MB.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('match-proofs', 'match-proofs', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
                               allowed_mime_types = excluded.allowed_mime_types;

do $$
declare p text;
begin
  -- Every policy replaced below was either unscoped (any user could write anywhere) or,
  -- for match-proofs, let every signed-in user read every dispute screenshot.
  foreach p in array array[
    'Auth upload avatars','Own delete avatars','Auth upload banners','Own delete banners',
    'Auth upload clips','clips_storage_insert','clips_storage_select',
    'mp_select','mp_insert','mp_delete',
    'avatars_insert_own','avatars_update_own','avatars_delete_own',
    'clips_insert_own','mp_insert_own','mp_select_participants','mp_delete_own']
  loop
    execute format('drop policy if exists %I on storage.objects', p);
  end loop;

  -- avatars + banners: <uid>/<file>
  create policy avatars_insert_own on storage.objects for insert to authenticated
    with check (bucket_id in ('avatars', 'banners') and (storage.foldername(name))[1] = auth.uid()::text);
  create policy avatars_update_own on storage.objects for update to authenticated
    using      (bucket_id in ('avatars', 'banners') and (storage.foldername(name))[1] = auth.uid()::text)
    with check (bucket_id in ('avatars', 'banners') and (storage.foldername(name))[1] = auth.uid()::text);
  create policy avatars_delete_own on storage.objects for delete to authenticated
    using (bucket_id in ('avatars', 'banners') and (storage.foldername(name))[1] = auth.uid()::text);

  -- clips: <uid>/<file>
  create policy clips_insert_own on storage.objects for insert to authenticated
    with check (bucket_id = 'clips' and (storage.foldername(name))[1] = auth.uid()::text);

  -- match-proofs (private): <kind>/<ref>/<uid>-<ts>.<ext>
  create policy mp_insert_own on storage.objects for insert to authenticated
    with check (bucket_id = 'match-proofs'
                and (storage.foldername(name))[1] in ('proofs', 'fixtures', 'br-proofs', 'evidence')
                and storage.filename(name) like auth.uid()::text || '-%');
  create policy mp_select_participants on storage.objects for select to authenticated
    using (bucket_id = 'match-proofs' and public.can_view_proof(name));
  create policy mp_delete_own on storage.objects for delete to authenticated
    using (bucket_id = 'match-proofs'
           and (storage.filename(name) like auth.uid()::text || '-%' or public.is_staff()));
end $$;

-- Clip comment counter is derived (the client can no longer write clips.comments_count).
do $$
begin
  if to_regclass('public.clips') is null or to_regclass('public.clip_comments') is null then return; end if;
  create or replace function public.sync_clip_comment_count()
  returns trigger language plpgsql security definer
  set search_path = public, extensions, pg_temp as $f$
  declare v_clip uuid := coalesce(new.clip_id, old.clip_id);
  begin
    update public.clips set comments_count = (select count(*) from public.clip_comments where clip_id = v_clip)
     where id = v_clip;
    return null;
  end $f$;
  revoke all on function public.sync_clip_comment_count() from public, anon, authenticated;
  drop trigger if exists trg_sync_clip_comment_count on public.clip_comments;
  create trigger trg_sync_clip_comment_count
    after insert or delete on public.clip_comments
    for each row execute function public.sync_clip_comment_count();
  -- Backfill so existing clips show the real number.
  update public.clips c set comments_count = (select count(*) from public.clip_comments where clip_id = c.id);
end $$;

-- ── §2  Tournaments ──────────────────────────────────────────────────────────
create or replace function public._num(p_text text)
returns numeric language sql immutable as $$
  select case when p_text ~ '^[0-9]+(\.[0-9]+)?$' then p_text::numeric else 0 end
$$;

create or replace function public.guard_tournament_write()
returns trigger language plpgsql
set search_path = public, extensions, pg_temp as $$
declare
  n_j jsonb := to_jsonb(new);
  o_j jsonb;
  v_fee numeric;
  v_max numeric;
  v_prz numeric;
begin
  if current_user not in ('anon', 'authenticated') or public.is_staff() then
    return new;
  end if;

  v_fee := public._num(n_j ->> 'entry_fee');
  v_max := public._num(n_j ->> 'max_players');
  v_prz := public._num(n_j ->> 'prize_amount');

  -- Community tournaments are fee-funded: they cannot promise more than they collect.
  -- (Platform-sponsored prizes are created by staff, who bypass this.) On UPDATE the rule
  -- applies only when the economics actually change, so pre-existing rows that predate it
  -- (e.g. a free tournament with a sponsored prize) can still be started/completed by their host.
  o_j := case when tg_op = 'UPDATE' then to_jsonb(old) end;
  if (tg_op = 'INSERT'
      or n_j -> 'entry_fee'    is distinct from o_j -> 'entry_fee'
      or n_j -> 'max_players'  is distinct from o_j -> 'max_players'
      or n_j -> 'prize_amount' is distinct from o_j -> 'prize_amount')
     and v_prz > v_fee * v_max then
    raise exception 'Prize pool (%) cannot exceed total entry fees (% × % players) for community tournaments',
      v_prz, v_fee, v_max using errcode = '23514';
  end if;

  if tg_op = 'INSERT' then
    new.created_by := auth.uid();      -- cannot create on someone else's behalf
    new.current_players := 0;          -- maintained by join_tournament()
    return new;
  end if;

  if n_j -> 'created_by' is distinct from o_j -> 'created_by' then
    raise exception 'tournament creator cannot be changed' using errcode = '42501';
  end if;
  if n_j -> 'current_players' is distinct from o_j -> 'current_players' then
    raise exception 'current_players is maintained by the server' using errcode = '42501';
  end if;
  if old.current_players > 0 and (
       n_j -> 'entry_fee'    is distinct from o_j -> 'entry_fee'
    or n_j -> 'prize_amount' is distinct from o_j -> 'prize_amount'
    or n_j -> 'currency'     is distinct from o_j -> 'currency') then
    raise exception 'entry fee, prize and currency are locked once players have registered'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_tournament_write on public.tournaments;
create trigger trg_guard_tournament_write
  before insert or update on public.tournaments
  for each row execute function public.guard_tournament_write();

-- ── §3  Ledger guard ─────────────────────────────────────────────────────────
create or replace function public.guard_ledger_insert()
returns trigger language plpgsql security definer
set search_path = public, extensions, pg_temp as $$
declare
  c_payout constant text[] := array['tournament_win', 'tournament_prize', 'tournament_payout', 'prize_payout'];
  v_creator_role text;
  v_collected numeric;
  v_refunded  numeric;
  v_paid_out  numeric;
  v_allowed   numeric;
  v_net_paid  numeric;
begin
  if new.delta <= 0 or new.ref_id is null then return new; end if;

  if new.ref_type = any (c_payout) then
    select p.role into v_creator_role
      from public.tournaments t left join public.profiles p on p.id = t.created_by
     where t.id = new.ref_id;

    -- Staff-created (sponsored) tournaments may pay out more than they collect.
    if coalesce(v_creator_role, 'USER') not in ('ADMIN', 'SUPER_ADMIN', 'MODERATOR') then
      select coalesce(-sum(delta) filter (where ref_type = 'tournament_entry'), 0),
             coalesce( sum(delta) filter (where ref_type = 'tournament_refund'), 0),
             coalesce( sum(delta) filter (where ref_type = any (c_payout)), 0)
        into v_collected, v_refunded, v_paid_out
        from public.pulsepoints_ledger where ref_id = new.ref_id;
      v_allowed := greatest(v_collected - v_refunded - v_paid_out, 0);
      if new.delta > v_allowed then
        raise warning 'clamped prize payout for tournament % from % to % (collected %)',
          new.ref_id, new.delta, v_allowed, v_collected;
        new.delta := v_allowed;
      end if;
    end if;

  elsif new.ref_type = 'tournament_refund' then
    -- A refund can never exceed what this user actually paid (net of earlier refunds).
    select coalesce(-sum(delta) filter (where ref_type = 'tournament_entry'), 0)
         - coalesce( sum(delta) filter (where ref_type = 'tournament_refund'), 0)
      into v_net_paid
      from public.pulsepoints_ledger where user_id = new.user_id and ref_id = new.ref_id;
    if new.delta > greatest(v_net_paid, 0) then
      raise warning 'clamped refund for user % tournament % from % to %',
        new.user_id, new.ref_id, new.delta, greatest(v_net_paid, 0);
      new.delta := greatest(v_net_paid, 0);
    end if;
  else
    return new;
  end if;

  new.balance_after := coalesce((select sum(delta) from public.pulsepoints_ledger where user_id = new.user_id), 0) + new.delta;
  return new;
end;
$$;

drop trigger if exists trg_guard_ledger_insert on public.pulsepoints_ledger;
create trigger trg_guard_ledger_insert
  before insert on public.pulsepoints_ledger
  for each row execute function public.guard_ledger_insert();

-- ── §4  Join bonus anti-farming ──────────────────────────────────────────────
create or replace function public.award_join_points()
returns trigger language plpgsql security definer
set search_path = public, extensions, pg_temp as $$
declare
  v_creator uuid;
  v_recent  int;
begin
  select created_by into v_creator from public.tournaments where id = new.tournament_id;
  if v_creator is not distinct from new.user_id then return new; end if;     -- not for your own event

  select count(*) into v_recent from public.pulsepoints_ledger
   where user_id = new.user_id and ref_type = 'tournament_join'
     and created_at > now() - interval '24 hours';
  if v_recent >= 5 then return new; end if;                                  -- daily cap

  insert into public.pulsepoints_ledger (user_id, delta, reason, ref_type, ref_id, balance_after)
  values (new.user_id, 10, 'Joined tournament', 'tournament_join', new.tournament_id,
          coalesce((select sum(delta) from public.pulsepoints_ledger where user_id = new.user_id), 0) + 10);
  return new;
end;
$$;

-- New internal functions: not callable by API roles.
do $$
declare f text;
begin
  foreach f in array array['guard_tournament_write()', 'guard_ledger_insert()', 'award_join_points()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;

-- Pure helper called from a non-definer trigger running as the API role.
revoke all on function public._num(text) from public, anon;
grant execute on function public._num(text) to authenticated, service_role;
