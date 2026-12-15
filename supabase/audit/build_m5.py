import json,re
S=json.load(open('supabase/audit/.work/schema.json'))
old=open('supabase/migrations/20260117000001_admin_system_upgrade.sql').read()
old2=open('supabase/migrations/20260622000001_tournament_system.sql').read()
def prod(n): return [f['def'] for f in S['functions'] if f['proname']==n][0].rstrip().rstrip(';')
def guard_fn(name, cond, sig):
    d=prod(name)
    if 'search_path' not in d.lower(): d=re.sub(r'(SECURITY DEFINER)',r"\1\n SET search_path TO 'public', 'pg_temp'",d,count=1,flags=re.I)
    m=re.search(r'\bbegin\b\s*\n',d,re.I); assert m,name
    g=f"BEGIN\n  IF NOT ({cond}) THEN\n    RAISE EXCEPTION 'not authorized' USING ERRCODE = '42501';\n  END IF;\n"
    d=d[:m.start()]+g+d[m.end():]
    return f"drop function if exists public.{name}({sig});\n{d};\nrevoke all on function public.{name}({sig}) from public, anon;\ngrant execute on function public.{name}({sig}) to authenticated, service_role;\n"
def tbl(src,name):
    m=re.search(r'create table (?:if not exists )?(?:public\.)?'+name+r'\b.*?\n\);',src,re.I|re.S); t=m.group(0)
    t=t.replace('uuid_generate_v4()','gen_random_uuid()')
    if name=='incidents': t=t.replace('automated_response BOOLEAN DEFAULT FALSE,','auto_response_triggered BOOLEAN DEFAULT FALSE,\n    auto_response_action TEXT,\n    assigned_username TEXT,')
    t=re.sub(r'CREATE TABLE IF NOT EXISTS','create table if not exists',t,flags=re.I)
    return t
staff_only=['incidents','incident_notes','moderation_cases','case_notes','offender_profiles','offense_history','fraud_flags','system_alerts']
out=["""-- Features the app ships but production never got: BR results, room codes, incidents, moderation cases, fraud flags,
-- dispute evidence, permissions, system alerts. Definitions come from the repo's earlier (never-applied) migrations,
-- adapted to production's real schema, and every table is closed by default (staff-only, or participant/owner-only).
-- It also puts permission checks on three tournament functions that production left open to every signed-in user
-- (found by the RPC sweep in docs/AUDIT_FINAL.md).
begin;

-- ── A. who may manage a tournament ──────────────────────────────────────────
create or replace function public.can_manage_tournament(p_tournament_id uuid, p_reporters boolean default false)
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and (
    public.is_staff()
    or exists (select 1 from public.tournaments t where t.id = p_tournament_id and t.created_by = auth.uid())
    or exists (select 1 from public.tournaments t join public.organizers o on o.id = t.organizer_id
               where t.id = p_tournament_id and o.owner_id = auth.uid())
    or exists (select 1 from public.tournament_staff s
               where s.tournament_id = p_tournament_id and s.user_id = auth.uid()
                 and (s.role in ('host', 'manager', 'bracket_manager') or (p_reporters and s.role in ('reporter', 'referee'))))
  )
$$;
revoke all on function public.can_manage_tournament(uuid, boolean) from public, anon;
grant execute on function public.can_manage_tournament(uuid, boolean) to authenticated, service_role;

-- ── B. close three functions that any signed-in user could call on any tournament ──
"""]
out.append(guard_fn('upsert_br_scoring_config',"public.can_manage_tournament(p_tournament_id)","uuid, integer, jsonb, text, text, integer"))
out.append(guard_fn('record_br_result',"public.can_manage_tournament(p_tournament_id, true)","uuid, uuid, integer, integer, integer"))
out.append(guard_fn('generate_round_robin_fixtures',"public.can_manage_tournament(p_tournament_id)","uuid, timestamp with time zone, integer"))
out.append("\n-- ── C. tables ───────────────────────────────────────────────────────────────\n")
for n in ['incidents','incident_notes','moderation_cases','case_notes','offender_profiles','offense_history','user_permissions','fraud_flags']:
    out.append(tbl(old,n)+'\n')
out.append(tbl(old2,'dispute_evidence')+'\n')
out.append("""create table if not exists public.system_alerts (
  id              uuid primary key default gen_random_uuid(),
  type            text not null default 'system',
  severity        text not null default 'info' check (severity in ('info','low','medium','high','critical')),
  title           text not null,
  message         text,
  acknowledged_by uuid references auth.users(id),
  acknowledged_at timestamptz,
  created_at      timestamptz not null default now()
);

create table if not exists public.br_game_results (
  id                uuid primary key default gen_random_uuid(),
  tournament_id     uuid not null references public.tournaments(id) on delete cascade,
  session_number    integer not null default 1 check (session_number >= 1),
  game_number       integer not null default 1 check (game_number >= 1),
  participant_id    uuid not null references public.tournament_participants(id) on delete cascade,
  kills             integer not null default 0 check (kills between 0 and 200),
  placement         integer not null default 1 check (placement between 1 and 500),
  placement_points  integer not null default 0,
  kill_points       numeric(8,2) not null default 0,
  total_points      numeric(8,2) not null default 0,
  proof_url         text,
  submitted_by      uuid references auth.users(id),
  is_verified       boolean not null default false,
  verified_by       uuid references auth.users(id),
  created_at        timestamptz not null default now(),
  unique (tournament_id, session_number, game_number, participant_id)
);

create table if not exists public.tournament_room_codes (
  id              uuid primary key default gen_random_uuid(),
  tournament_id   uuid not null references public.tournaments(id) on delete cascade,
  session_number  integer not null default 1,
  game_number     integer not null default 1,
  room_id         text not null check (length(room_id) between 1 and 120),
  room_password   text not null check (length(room_password) between 1 and 120),
  opens_at        timestamptz,
  note            text check (length(note) <= 500),
  created_by      uuid references auth.users(id),
  created_at      timestamptz not null default now(),
  unique (tournament_id, session_number, game_number)
);

-- ── D. row level security: closed by default ───────────────────────────────
""")
for t in staff_only:
    out.append(f"""alter table public.{t} enable row level security;
drop policy if exists {t}_staff on public.{t};
create policy {t}_staff on public.{t} for all to authenticated using (public.is_staff()) with check (public.is_staff());
revoke all on public.{t} from anon, public;
grant select, insert, update, delete on public.{t} to authenticated, service_role;
""")
out.append("""
alter table public.user_permissions enable row level security;
drop policy if exists user_permissions_read on public.user_permissions;
drop policy if exists user_permissions_admin_write on public.user_permissions;
create policy user_permissions_read on public.user_permissions for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
create policy user_permissions_admin_write on public.user_permissions for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
revoke all on public.user_permissions from anon, public;
grant select, insert, update, delete on public.user_permissions to authenticated, service_role;

alter table public.dispute_evidence enable row level security;
drop policy if exists dispute_evidence_read on public.dispute_evidence;
drop policy if exists dispute_evidence_insert on public.dispute_evidence;
drop policy if exists dispute_evidence_staff on public.dispute_evidence;
create policy dispute_evidence_read on public.dispute_evidence for select to authenticated
  using (uploaded_by = auth.uid() or public.is_staff()
         or exists (select 1 from public.disputes d where d.id = dispute_id and d.opened_by = auth.uid()));
create policy dispute_evidence_insert on public.dispute_evidence for insert to authenticated
  with check (uploaded_by = auth.uid()
              and (public.is_staff() or exists (select 1 from public.disputes d where d.id = dispute_id and d.opened_by = auth.uid())));
create policy dispute_evidence_staff on public.dispute_evidence for all to authenticated
  using (public.is_staff()) with check (public.is_staff());
revoke all on public.dispute_evidence from anon, public;
grant select, insert, update, delete on public.dispute_evidence to authenticated, service_role;

-- BR results are public (they are the leaderboard); only submit_br_game_result / staff may write.
alter table public.br_game_results enable row level security;
drop policy if exists br_game_results_read on public.br_game_results;
drop policy if exists br_game_results_staff on public.br_game_results;
create policy br_game_results_read on public.br_game_results for select to anon, authenticated using (true);
create policy br_game_results_staff on public.br_game_results for all to authenticated
  using (public.can_manage_tournament(tournament_id, true)) with check (public.can_manage_tournament(tournament_id, true));
revoke all on public.br_game_results from anon, public;
grant select on public.br_game_results to anon;
grant select, insert, update, delete on public.br_game_results to authenticated, service_role;

-- Room codes are secrets: only registered, non-withdrawn participants and the tournament's managers can read them.
alter table public.tournament_room_codes enable row level security;
drop policy if exists tournament_room_codes_read on public.tournament_room_codes;
create policy tournament_room_codes_read on public.tournament_room_codes for select to authenticated
  using (public.can_manage_tournament(tournament_id, true)
         or exists (select 1 from public.tournament_participants tp
                    where tp.tournament_id = tournament_room_codes.tournament_id and tp.user_id = auth.uid()
                      and tp.status not in ('withdrawn', 'dropped', 'disqualified')));
revoke all on public.tournament_room_codes from anon, public;
grant select on public.tournament_room_codes to authenticated;
grant all on public.tournament_room_codes to service_role;

-- ── E. server-side writes ────────────────────────────────────────────────────
drop function if exists public.submit_br_game_result(uuid, integer, integer, uuid, integer, integer, text);
create function public.submit_br_game_result(
  p_tournament_id uuid, p_session_number integer, p_game_number integer, p_participant_id uuid,
  p_kills integer, p_placement integer, p_proof_url text default null
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_uid     uuid := auth.uid();
  v_part    public.tournament_participants%rowtype;
  v_t       public.tournaments%rowtype;
  v_cfg     public.br_scoring_configs%rowtype;
  v_manager boolean;
  v_pp      integer;
  v_kp      numeric(8,2);
  v_total   numeric(8,2);
  v_id      uuid;
  v_existing public.br_game_results%rowtype;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  select * into v_t from public.tournaments where id = p_tournament_id;
  if not found then raise exception 'tournament not found'; end if;
  select * into v_part from public.tournament_participants
   where id = p_participant_id and tournament_id = p_tournament_id and status in ('joined', 'checked_in');
  if not found then raise exception 'participant is not registered in this tournament'; end if;

  v_manager := public.can_manage_tournament(p_tournament_id, true);
  if v_part.user_id <> v_uid and not v_manager then
    raise exception 'you can only submit your own results' using errcode = '42501';
  end if;
  if v_t.status not in ('upcoming', 'ongoing') then raise exception 'tournament is %', v_t.status; end if;
  if p_kills is null or p_kills not between 0 and 200 then raise exception 'kills must be between 0 and 200'; end if;
  if p_placement is null or p_placement not between 1 and 500 then raise exception 'placement must be between 1 and 500'; end if;
  if p_session_number is null or p_session_number < 1 or p_game_number is null or p_game_number < 1 then
    raise exception 'invalid session or game number';
  end if;
  -- proof must be a private-bucket reference under this tournament, uploaded by the player (managers may attach any)
  if p_proof_url is not null and not v_manager
     and p_proof_url not like 'proof:br-proofs/' || p_tournament_id::text || '/' || v_uid::text || '-%' then
    raise exception 'invalid proof reference';
  end if;

  select * into v_existing from public.br_game_results
   where tournament_id = p_tournament_id and session_number = p_session_number
     and game_number = p_game_number and participant_id = p_participant_id;
  if found and v_existing.is_verified and not v_manager then
    raise exception 'this result is verified and can only be changed by the organizer';
  end if;

  select * into v_cfg from public.br_scoring_configs where tournament_id = p_tournament_id;
  if found then
    v_pp := coalesce((v_cfg.placement_points ->> (p_placement - 1))::integer, 0);
    v_kp := p_kills * v_cfg.kill_points;
  else
    v_pp := case when p_placement = 1 then 10 when p_placement = 2 then 6 when p_placement = 3 then 5
                 when p_placement = 4 then 4 when p_placement = 5 then 3 when p_placement between 6 and 10 then 2
                 when p_placement between 11 and 15 then 1 else 0 end;
    v_kp := p_kills;
  end if;
  v_total := v_pp + v_kp;

  insert into public.br_game_results (tournament_id, session_number, game_number, participant_id, kills, placement,
                                      placement_points, kill_points, total_points, proof_url, submitted_by)
  values (p_tournament_id, p_session_number, p_game_number, p_participant_id, p_kills, p_placement,
          v_pp, v_kp, v_total, p_proof_url, v_uid)
  on conflict (tournament_id, session_number, game_number, participant_id) do update set
    kills = excluded.kills, placement = excluded.placement, placement_points = excluded.placement_points,
    kill_points = excluded.kill_points, total_points = excluded.total_points,
    proof_url = coalesce(excluded.proof_url, public.br_game_results.proof_url), submitted_by = v_uid
  returning id into v_id;

  -- standings are keyed by the player's user id (FK to profiles)
  insert into public.tournament_br_standings (tournament_id, participant_id, matches_played, total_kills,
                                              placement_points, total_placements, chicken_dinners)
  select p_tournament_id, v_part.user_id, count(*)::integer, sum(r.kills)::integer, sum(r.placement_points)::integer,
         sum(r.placement)::integer, (count(*) filter (where r.placement = 1))::integer
    from public.br_game_results r where r.tournament_id = p_tournament_id and r.participant_id = p_participant_id
  on conflict (tournament_id, participant_id) do update set
    matches_played = excluded.matches_played, total_kills = excluded.total_kills,
    placement_points = excluded.placement_points, total_placements = excluded.total_placements,
    chicken_dinners = excluded.chicken_dinners, updated_at = now();

  return jsonb_build_object('success', true, 'result_id', v_id, 'placement_points', v_pp,
                            'kill_points', v_kp, 'total_points', v_total);
end;
$$;
revoke all on function public.submit_br_game_result(uuid, integer, integer, uuid, integer, integer, text) from public, anon;
grant execute on function public.submit_br_game_result(uuid, integer, integer, uuid, integer, integer, text) to authenticated, service_role;

drop function if exists public.upsert_room_code(uuid, integer, integer, text, text, timestamptz, text);
create function public.upsert_room_code(
  p_tournament_id uuid, p_session integer, p_game integer, p_room_id text, p_room_password text,
  p_opens_at timestamptz default null, p_note text default null
) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.can_manage_tournament(p_tournament_id) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  insert into public.tournament_room_codes (tournament_id, session_number, game_number, room_id, room_password, opens_at, note, created_by)
  values (p_tournament_id, greatest(coalesce(p_session, 1), 1), greatest(coalesce(p_game, 1), 1), p_room_id, p_room_password, p_opens_at, p_note, auth.uid())
  on conflict (tournament_id, session_number, game_number) do update set
    room_id = excluded.room_id, room_password = excluded.room_password, opens_at = excluded.opens_at, note = excluded.note;
end;
$$;
revoke all on function public.upsert_room_code(uuid, integer, integer, text, text, timestamptz, text) from public, anon;
grant execute on function public.upsert_room_code(uuid, integer, integer, text, text, timestamptz, text) to authenticated, service_role;

""")
# moderation RPCs (staff only)
for n,sig in [('increment_case_notes','uuid'),('append_case_history','uuid, jsonb'),('record_offense','uuid, uuid, text, text, text')]:
    m=re.search(r'create or replace function (?:public\.)?'+n+r'\(.*?\$\$;',old,re.I|re.S); d=m.group(0)
    d=d.replace('CREATE OR REPLACE FUNCTION','create function',1).replace('create or replace function','create function',1)
    d=re.sub(r'LANGUAGE plpgsql AS \$\$\s*\n(DECLARE\b.*?\n)?BEGIN',lambda mm:'LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$\n'+(mm.group(1) or '')+"BEGIN\n  IF NOT public.is_staff() THEN RAISE EXCEPTION 'not authorized' USING ERRCODE = '42501'; END IF;",d,count=1,flags=re.S|re.I)
    assert 'is_staff' in d,n
    out.append(f"drop function if exists public.{n}({sig});\n{d}\nrevoke all on function public.{n}({sig}) from public, anon;\ngrant execute on function public.{n}({sig}) to authenticated, service_role;\n")
out.append("""
-- live updates for the two tables the tournament page subscribes to (RLS still filters what each subscriber receives)
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['br_game_results', 'tournament_room_codes'] loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;

commit;
""")
open('supabase/migrations/20261126000005_missing_features_and_rpc_guards.sql','w').write('\n'.join(out))
print(len('\n'.join(out).splitlines()),'lines')
