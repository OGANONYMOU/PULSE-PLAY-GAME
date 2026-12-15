-- Features the app ships but production never got: BR results, room codes, incidents, moderation cases, fraud flags,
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

drop function if exists public.upsert_br_scoring_config(uuid, integer, jsonb, text, text, integer);
CREATE OR REPLACE FUNCTION public.upsert_br_scoring_config(p_tournament_id uuid, p_kill_points integer, p_placement_points jsonb, p_preset_name text, p_game_mode text, p_games_per_session integer)
 RETURNS br_scoring_configs
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_row public.br_scoring_configs;
BEGIN
  IF NOT (public.can_manage_tournament(p_tournament_id)) THEN
    RAISE EXCEPTION 'not authorized' USING ERRCODE = '42501';
  END IF;
  insert into public.br_scoring_configs (tournament_id, kill_points, placement_points, preset_name, game_mode, games_per_session)
  values (p_tournament_id, p_kill_points, p_placement_points, p_preset_name, p_game_mode, p_games_per_session)
  on conflict (tournament_id) do update set
    kill_points        = excluded.kill_points,
    placement_points   = excluded.placement_points,
    preset_name        = excluded.preset_name,
    game_mode           = excluded.game_mode,
    games_per_session  = excluded.games_per_session,
    updated_at         = now()
  returning * into v_row;
  return v_row;
end;
$function$;
revoke all on function public.upsert_br_scoring_config(uuid, integer, jsonb, text, text, integer) from public, anon;
grant execute on function public.upsert_br_scoring_config(uuid, integer, jsonb, text, text, integer) to authenticated, service_role;

drop function if exists public.record_br_result(uuid, uuid, integer, integer, integer);
CREATE OR REPLACE FUNCTION public.record_br_result(p_tournament_id uuid, p_participant_id uuid, p_kills integer, p_placement integer, p_total_players integer DEFAULT 100)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id         uuid := auth.uid();
  v_placement_pts   int;
BEGIN
  IF NOT (public.can_manage_tournament(p_tournament_id, true)) THEN
    RAISE EXCEPTION 'not authorized' USING ERRCODE = '42501';
  END IF;
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  -- PUBG-style placement points
  v_placement_pts := CASE
    WHEN p_placement = 1  THEN 15
    WHEN p_placement = 2  THEN 12
    WHEN p_placement = 3  THEN 10
    WHEN p_placement = 4  THEN 8
    WHEN p_placement = 5  THEN 6
    WHEN p_placement <= 10 THEN 4
    WHEN p_placement <= 15 THEN 2
    WHEN p_placement <= 20 THEN 1
    ELSE 0
  END;

  INSERT INTO public.tournament_br_standings (
    tournament_id, participant_id,
    matches_played, total_kills, placement_points,
    chicken_dinners, total_placements
  ) VALUES (
    p_tournament_id, p_participant_id,
    1, p_kills, v_placement_pts,
    CASE WHEN p_placement = 1 THEN 1 ELSE 0 END,
    p_placement
  )
  ON CONFLICT (tournament_id, participant_id) DO UPDATE SET
    matches_played   = tournament_br_standings.matches_played + 1,
    total_kills      = tournament_br_standings.total_kills + p_kills,
    placement_points = tournament_br_standings.placement_points + v_placement_pts,
    chicken_dinners  = tournament_br_standings.chicken_dinners
                       + CASE WHEN p_placement = 1 THEN 1 ELSE 0 END,
    total_placements = tournament_br_standings.total_placements + p_placement,
    updated_at       = now();

  RETURN jsonb_build_object(
    'success',        true,
    'placement_pts',  v_placement_pts,
    'total_pts',      p_kills + v_placement_pts
  );
END;
$function$;
revoke all on function public.record_br_result(uuid, uuid, integer, integer, integer) from public, anon;
grant execute on function public.record_br_result(uuid, uuid, integer, integer, integer) to authenticated, service_role;

drop function if exists public.generate_round_robin_fixtures(uuid, timestamp with time zone, integer);
CREATE OR REPLACE FUNCTION public.generate_round_robin_fixtures(p_tournament_id uuid, p_start_date timestamp with time zone DEFAULT now(), p_interval_hours integer DEFAULT 24)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_participants  uuid[];
  v_n             int;
  v_rounds        int;
  v_round         int;
  v_match_num     int := 0;
  v_fixtures_made int := 0;
  v_teams         uuid[];
  i               int;
  v_home          uuid;
  v_away          uuid;
  v_sched         timestamptz;
BEGIN
  IF NOT (public.can_manage_tournament(p_tournament_id)) THEN
    RAISE EXCEPTION 'not authorized' USING ERRCODE = '42501';
  END IF;
  -- Collect active participants
  SELECT ARRAY_AGG(user_id ORDER BY joined_at)
  INTO v_participants
  FROM public.tournament_participants
  WHERE tournament_id = p_tournament_id
    AND status IN ('joined','checked_in');

  v_n := COALESCE(array_length(v_participants, 1), 0);

  IF v_n < 2 THEN
    RAISE EXCEPTION 'need at least 2 participants, found %', v_n;
  END IF;

  -- Add bye if odd number
  IF v_n % 2 = 1 THEN
    v_participants := v_participants || ARRAY[NULL::uuid];
    v_n := v_n + 1;
  END IF;

  v_rounds := v_n - 1;

  -- Delete any existing fixtures for this tournament
  DELETE FROM public.tournament_fixtures WHERE tournament_id = p_tournament_id;

  v_teams := v_participants;

  FOR v_round IN 1..v_rounds LOOP
    v_sched := p_start_date + ((v_round - 1) * p_interval_hours * interval '1 hour');

    FOR i IN 1..(v_n / 2) LOOP
      v_home := v_teams[i];
      v_away := v_teams[v_n + 1 - i];

      -- Skip bye matches (NULL participant)
      IF v_home IS NOT NULL AND v_away IS NOT NULL THEN
        v_match_num := v_match_num + 1;

        INSERT INTO public.tournament_fixtures (
          tournament_id, round, match_number,
          home_participant_id, away_participant_id,
          status, scheduled_at
        ) VALUES (
          p_tournament_id, v_round, v_match_num,
          v_home, v_away,
          'scheduled', v_sched
        );

        v_fixtures_made := v_fixtures_made + 1;
      END IF;
    END LOOP;

    -- Rotate: fix first element, rotate the rest
    v_teams := ARRAY[v_teams[1]]
      || v_teams[v_n:v_n]
      || v_teams[2:v_n - 1];
  END LOOP;

  RETURN jsonb_build_object(
    'success',          true,
    'fixtures_created', v_fixtures_made,
    'rounds',           v_rounds,
    'participants',     v_n
  );
END;
$function$;
revoke all on function public.generate_round_robin_fixtures(uuid, timestamp with time zone, integer) from public, anon;
grant execute on function public.generate_round_robin_fixtures(uuid, timestamp with time zone, integer) to authenticated, service_role;


-- ── C. tables ───────────────────────────────────────────────────────────────

create table if not exists public.incidents (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    incident_number   TEXT UNIQUE NOT NULL,
    type              TEXT NOT NULL
                        CHECK (type IN ('report_spike','dispute_spike','suspicious_activity','failed_action',
                                        'moderation_backlog','no_show_spike','system_health','security_alert','fraud_detected')),
    severity          TEXT NOT NULL CHECK (severity IN ('low','medium','high','critical')),
    status            TEXT NOT NULL DEFAULT 'new'
                        CHECK (status IN ('new','acknowledged','investigating','resolved','escalated')),
    title             TEXT NOT NULL,
    description       TEXT NOT NULL,
    affected_entities JSONB DEFAULT '[]',
    metrics           JSONB DEFAULT '[]',
    assigned_to       UUID REFERENCES auth.users(id),
    acknowledged_by   UUID REFERENCES auth.users(id),
    acknowledged_at   TIMESTAMP WITH TIME ZONE,
    resolved_by       UUID REFERENCES auth.users(id),
    resolved_at       TIMESTAMP WITH TIME ZONE,
    sla_deadline      TIMESTAMP WITH TIME ZONE,
    auto_response_triggered BOOLEAN DEFAULT FALSE,
    auto_response_action TEXT,
    assigned_username TEXT,
    created_at        TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at        TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

create table if not exists public.incident_notes (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    incident_id         UUID NOT NULL REFERENCES public.incidents(id) ON DELETE CASCADE,
    author_id           UUID NOT NULL REFERENCES auth.users(id),
    author_username     TEXT NOT NULL,
    content             TEXT NOT NULL,
    is_system_generated BOOLEAN DEFAULT FALSE,
    created_at          TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

create table if not exists public.moderation_cases (
    id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_number            TEXT UNIQUE NOT NULL,
    status                 TEXT NOT NULL DEFAULT 'new'
                             CHECK (status IN ('new','assigned','reviewing','evidence_gathering',
                                               'awaiting_response','action_taken','escalated','resolved','dismissed')),
    priority               TEXT NOT NULL DEFAULT 'medium'
                             CHECK (priority IN ('low','medium','high','urgent')),

    reporter_id            UUID NOT NULL REFERENCES auth.users(id),
    reporter_username      TEXT NOT NULL,

    subject_type           TEXT NOT NULL
                             CHECK (subject_type IN ('post','clip','comment','user','tournament','message')),
    subject_id             TEXT NOT NULL,
    subject_author_id      UUID NOT NULL REFERENCES auth.users(id),
    subject_author_username TEXT NOT NULL,
    subject_content        TEXT,
    subject_url            TEXT,

    offense_type           TEXT NOT NULL
                             CHECK (offense_type IN ('harassment','hate_speech','spam','inappropriate_content',
                                                     'cheating','impersonation','scam','copyright','violence','other')),
    description            TEXT NOT NULL,
    evidence_urls          TEXT[] DEFAULT '{}',

    assigned_to            UUID REFERENCES auth.users(id),
    assigned_at            TIMESTAMP WITH TIME ZONE,
    assigned_by            UUID REFERENCES auth.users(id),

    created_at             TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at             TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    due_at                 TIMESTAMP WITH TIME ZONE,
    resolved_at            TIMESTAMP WITH TIME ZONE,
    reviewing_started_at   TIMESTAMP WITH TIME ZONE,

    action_taken           TEXT,
    action_reason          TEXT,
    action_metadata        JSONB,

    is_violation           BOOLEAN,
    violation_severity     TEXT CHECK (violation_severity IN ('minor','moderate','severe')),

    notes_count            INTEGER DEFAULT 0,
    history                JSONB DEFAULT '[]'
);

create table if not exists public.case_notes (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    case_id        UUID NOT NULL REFERENCES public.moderation_cases(id) ON DELETE CASCADE,
    author_id      UUID NOT NULL REFERENCES auth.users(id),
    author_username TEXT NOT NULL,
    author_role    TEXT NOT NULL,
    content        TEXT NOT NULL,
    note_type      TEXT NOT NULL DEFAULT 'internal'
                     CHECK (note_type IN ('internal','user_visible','system')),
    created_at     TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

create table if not exists public.offender_profiles (
    user_id              UUID PRIMARY KEY REFERENCES auth.users(id),
    total_cases          INTEGER DEFAULT 0,
    violations_confirmed INTEGER DEFAULT 0,
    violations_dismissed INTEGER DEFAULT 0,
    current_strikes      INTEGER DEFAULT 0,
    last_offense_at      TIMESTAMP WITH TIME ZONE,
    risk_score           INTEGER DEFAULT 0 CHECK (risk_score BETWEEN 0 AND 100),
    updated_at           TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

create table if not exists public.offense_history (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id      UUID NOT NULL REFERENCES auth.users(id),
    case_id      UUID NOT NULL REFERENCES public.moderation_cases(id),
    offense_type TEXT NOT NULL,
    severity     TEXT NOT NULL CHECK (severity IN ('minor','moderate','severe')),
    action_taken TEXT NOT NULL,
    created_at   TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

create table if not exists public.user_permissions (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID NOT NULL REFERENCES auth.users(id),
    permission TEXT NOT NULL,
    scope_type TEXT NOT NULL CHECK (scope_type IN ('global','organizer','tournament','community')),
    scope_id   TEXT,
    granted_by UUID NOT NULL REFERENCES auth.users(id),
    granted_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    expires_at TIMESTAMP WITH TIME ZONE,
    is_active  BOOLEAN DEFAULT TRUE,
    notes      TEXT
);

create table if not exists public.fraud_flags (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    tournament_id        UUID,           -- FK added conditionally below
    match_id             UUID,
    user_id              UUID REFERENCES auth.users(id),
    flag_type            TEXT NOT NULL
                           CHECK (flag_type IN ('repeated_winner','abnormal_scores','suspicious_timing',
                                                'account_cluster','reported_by_users')),
    severity             TEXT NOT NULL CHECK (severity IN ('low','medium','high')),
    evidence             JSONB,
    status               TEXT NOT NULL DEFAULT 'open'
                           CHECK (status IN ('open','under_investigation','confirmed','dismissed')),
    investigated_by      UUID REFERENCES auth.users(id),
    investigation_notes  TEXT,
    created_at           TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_at           TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

create table if not exists public.dispute_evidence (
  id                uuid        DEFAULT gen_random_uuid() PRIMARY KEY,
  dispute_id        uuid        NOT NULL REFERENCES public.disputes(id) ON DELETE CASCADE,
  uploaded_by       uuid        NOT NULL REFERENCES auth.users(id),
  uploader_username text        NOT NULL,
  evidence_type     text        NOT NULL DEFAULT 'screenshot'
                                CHECK (evidence_type IN ('screenshot','video','replay','chat_log','witness_statement','other')),
  file_url          text        NOT NULL,
  file_hash         text        DEFAULT '',
  description       text        NOT NULL DEFAULT '',
  uploaded_at       timestamptz DEFAULT now()
);

create table if not exists public.system_alerts (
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

alter table public.incidents enable row level security;
drop policy if exists incidents_staff on public.incidents;
create policy incidents_staff on public.incidents for all to authenticated using (public.is_staff()) with check (public.is_staff());
revoke all on public.incidents from anon, public;
grant select, insert, update, delete on public.incidents to authenticated, service_role;

alter table public.incident_notes enable row level security;
drop policy if exists incident_notes_staff on public.incident_notes;
create policy incident_notes_staff on public.incident_notes for all to authenticated using (public.is_staff()) with check (public.is_staff());
revoke all on public.incident_notes from anon, public;
grant select, insert, update, delete on public.incident_notes to authenticated, service_role;

alter table public.moderation_cases enable row level security;
drop policy if exists moderation_cases_staff on public.moderation_cases;
create policy moderation_cases_staff on public.moderation_cases for all to authenticated using (public.is_staff()) with check (public.is_staff());
revoke all on public.moderation_cases from anon, public;
grant select, insert, update, delete on public.moderation_cases to authenticated, service_role;

alter table public.case_notes enable row level security;
drop policy if exists case_notes_staff on public.case_notes;
create policy case_notes_staff on public.case_notes for all to authenticated using (public.is_staff()) with check (public.is_staff());
revoke all on public.case_notes from anon, public;
grant select, insert, update, delete on public.case_notes to authenticated, service_role;

alter table public.offender_profiles enable row level security;
drop policy if exists offender_profiles_staff on public.offender_profiles;
create policy offender_profiles_staff on public.offender_profiles for all to authenticated using (public.is_staff()) with check (public.is_staff());
revoke all on public.offender_profiles from anon, public;
grant select, insert, update, delete on public.offender_profiles to authenticated, service_role;

alter table public.offense_history enable row level security;
drop policy if exists offense_history_staff on public.offense_history;
create policy offense_history_staff on public.offense_history for all to authenticated using (public.is_staff()) with check (public.is_staff());
revoke all on public.offense_history from anon, public;
grant select, insert, update, delete on public.offense_history to authenticated, service_role;

alter table public.fraud_flags enable row level security;
drop policy if exists fraud_flags_staff on public.fraud_flags;
create policy fraud_flags_staff on public.fraud_flags for all to authenticated using (public.is_staff()) with check (public.is_staff());
revoke all on public.fraud_flags from anon, public;
grant select, insert, update, delete on public.fraud_flags to authenticated, service_role;

alter table public.system_alerts enable row level security;
drop policy if exists system_alerts_staff on public.system_alerts;
create policy system_alerts_staff on public.system_alerts for all to authenticated using (public.is_staff()) with check (public.is_staff());
revoke all on public.system_alerts from anon, public;
grant select, insert, update, delete on public.system_alerts to authenticated, service_role;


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


drop function if exists public.increment_case_notes(uuid);
create function public.increment_case_notes(case_uuid UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT public.is_staff() THEN RAISE EXCEPTION 'not authorized' USING ERRCODE = '42501'; END IF;
  UPDATE public.moderation_cases
  SET notes_count = notes_count + 1, updated_at = NOW()
  WHERE id = case_uuid;
END;
$$;
revoke all on function public.increment_case_notes(uuid) from public, anon;
grant execute on function public.increment_case_notes(uuid) to authenticated, service_role;

drop function if exists public.append_case_history(uuid, jsonb);
create function public.append_case_history(case_uuid UUID, entry JSONB)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT public.is_staff() THEN RAISE EXCEPTION 'not authorized' USING ERRCODE = '42501'; END IF;
  UPDATE public.moderation_cases
  SET history = history || entry, updated_at = NOW()
  WHERE id = case_uuid;
END;
$$;
revoke all on function public.append_case_history(uuid, jsonb) from public, anon;
grant execute on function public.append_case_history(uuid, jsonb) to authenticated, service_role;

drop function if exists public.record_offense(uuid, uuid, text, text, text);
create function public.record_offense(
  p_user_id    UUID,
  p_case_id    UUID,
  p_offense_type TEXT,
  p_severity   TEXT,
  p_action_taken TEXT
) RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_strikes    INTEGER;
  v_total      INTEGER;
  v_violations INTEGER;
  v_risk       INTEGER;
BEGIN
  IF NOT public.is_staff() THEN RAISE EXCEPTION 'not authorized' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.offense_history (user_id, case_id, offense_type, severity, action_taken)
  VALUES (p_user_id, p_case_id, p_offense_type, p_severity, p_action_taken);

  SELECT COUNT(*)::INTEGER,
         COUNT(*) FILTER (WHERE is_violation = TRUE)::INTEGER
  INTO v_total, v_violations
  FROM public.moderation_cases
  WHERE subject_author_id = p_user_id;

  SELECT COALESCE(SUM(
    CASE severity
      WHEN 'minor'    THEN 0.33
      WHEN 'moderate' THEN 1
      WHEN 'severe'   THEN 2
      ELSE 0
    END
  ), 0)::INTEGER
  INTO v_strikes
  FROM public.offense_history WHERE user_id = p_user_id;

  v_risk := LEAST(100,
    (v_violations * 10) + (v_strikes * 15) +
    (SELECT COUNT(*) * 20 FROM public.offense_history WHERE user_id = p_user_id AND action_taken = 'ban')
  );

  INSERT INTO public.offender_profiles
    (user_id, total_cases, violations_confirmed, current_strikes, last_offense_at, risk_score, updated_at)
  VALUES
    (p_user_id, v_total, v_violations, v_strikes, NOW(), v_risk, NOW())
  ON CONFLICT (user_id) DO UPDATE SET
    total_cases = v_total, violations_confirmed = v_violations,
    current_strikes = v_strikes, last_offense_at = NOW(),
    risk_score = v_risk, updated_at = NOW();
END;
$$;
revoke all on function public.record_offense(uuid, uuid, text, text, text) from public, anon;
grant execute on function public.record_offense(uuid, uuid, text, text, text) to authenticated, service_role;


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
