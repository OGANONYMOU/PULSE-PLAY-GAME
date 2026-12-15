-- Read-only post-release verification. Safe to run any time, on production or a copy: it only reads catalogs.
-- Every row must say PASS (the SUPER_ADMIN row is a WARN until you create one).
with checks(name, ok, warn_only) as (values
  ('RLS is enabled on every public table',
     not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                 where n.nspname = 'public' and c.relkind in ('r','p') and not c.relrowsecurity), false),
  ('anon cannot read profiles.email', not has_column_privilege('anon', 'public.profiles', 'email', 'select'), false),
  ('anon cannot read profiles.phone', not has_column_privilege('anon', 'public.profiles', 'phone', 'select'), false),
  ('signed-in users cannot read other people''s email via profiles', not has_column_privilege('authenticated', 'public.profiles', 'email', 'select'), false),
  ('private profile views run with their scoped view-owner permissions',
     exists (select 1 from pg_class where oid = 'public.my_profile'::regclass
             and coalesce(reloptions, '{}') @> array['security_invoker=false'])
     and exists (select 1 from pg_class where oid = 'public.admin_profiles'::regclass
                 and coalesce(reloptions, '{}') @> array['security_invoker=false'])
     and not has_table_privilege('anon', 'public.my_profile', 'select')
     and not has_table_privilege('anon', 'public.admin_profiles', 'select'), false),
  ('profile write guard trigger is installed',
     exists (select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid
             where c.relname = 'profiles' and not t.tgisinternal and t.tgname ilike '%guard%'), false),
  ('no function is callable by signed-out visitors outside the allowlist',
     not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
                 and has_function_privilege('anon', p.oid, 'execute')
                 and p.proname not in ('auth_role','is_admin','is_staff','is_admin_or_moderator','has_global_permission','can_host_for_organizer',
                                       'get_tournament_role','get_my_tournament_role','get_community_stats','auto_expire_tournaments')
                 and p.proname not like 'uuid%'), false),
  ('every SECURITY DEFINER function pins search_path',
     not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef
                 and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')), false),
  ('legacy open policies are gone',
     not exists (select 1 from pg_policies where policyname in
        ('Authenticated users can register','Users can withdraw themselves','Anyone can upload avatars','clips_auth_upload',
         'Service role inserts audit logs','Users can write audit entries')), false),
  ('required functions exist',
     (select count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in
        ('join_tournament','withdraw_from_tournament','award_gamercred','can_manage_tournament','submit_br_game_result',
         'upsert_room_code','admin_delete_user','admin_advance_match_winner','can_view_proof','create_notification')) >= 10, false),
  ('feature tables exist',
     (select count(*) from pg_tables where schemaname = 'public' and tablename in
        ('br_game_results','tournament_room_codes','incidents','incident_notes','moderation_cases','case_notes',
         'offender_profiles','offense_history','user_permissions','fraud_flags','dispute_evidence','system_alerts')) = 12, false),
  ('private bucket match-proofs exists and is NOT public',
     exists (select 1 from storage.buckets where id = 'match-proofs' and not public), false),
  ('avatars and clips buckets exist', (select count(*) from storage.buckets where id in ('avatars','clips')) = 2, false),
  ('storage.objects has no unscoped write policy',
     not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects'
                 and cmd in ('INSERT','UPDATE','DELETE','ALL') and coalesce(with_check, qual, '') !~ 'uid\(\)'), false),  -- 'uid()' also matches auth.uid() however the role's search_path prints it
  ('every ADMIN/MODERATOR policy also covers SUPER_ADMIN',
     not exists (select 1 from pg_policies where schemaname in ('public','storage')
                 and (qual like '%''ADMIN''::text, ''MODERATOR''::text]%' or with_check like '%''ADMIN''::text, ''MODERATOR''::text]%')
                 and coalesce(qual, '') || coalesce(with_check, '') not like '%SUPER_ADMIN%'), false),
  ('trigger keeps tournaments.current_players in sync', exists (select 1 from pg_trigger where tgname = 'trg_sync_player_count'), false),
  ('at least one SUPER_ADMIN exists (create one: supabase/release/bootstrap_super_admin.sql)',
     exists (select 1 from public.profiles where role = 'SUPER_ADMIN'), true)
)
select case when ok then 'PASS' when warn_only then 'WARN' else 'FAIL' end as result, name from checks order by ok, name;
