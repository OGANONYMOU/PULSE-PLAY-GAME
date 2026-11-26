-- Production carried differently named legacy policies that survived 000001/000002 and, because permissive
-- policies are OR-ed, kept the original holes open. Found by the baseline audit (docs/AUDIT_BASELINE.md).
begin;

-- 1. Joining/withdrawing is server-side only (join_tournament / withdraw_from_tournament).
drop policy if exists "Authenticated users can register" on public.tournament_participants;
drop policy if exists "Users can withdraw themselves"    on public.tournament_participants;

-- 2. Audit logs: anyone could insert rows as anyone. Writers may only log as themselves.
do $$
declare t text;
begin
  foreach t in array array['audit_logs', 'audit_log'] loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('drop policy if exists %I on public.%I', t || '_insert_own_actor', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (actor_id is null or actor_id = auth.uid())', t || '_insert_own_actor', t);
  end loop;
end $$;
drop policy if exists "Service role inserts audit logs" on public.audit_logs;
drop policy if exists "Users can write audit entries"   on public.audit_log;

-- 3. Storage: legacy policies allowed uploads to any path; the folder-scoped ones from 000002 are the intended set.
drop policy if exists "Anyone can upload avatars"    on storage.objects;
drop policy if exists "Users can delete own avatar"  on storage.objects;
drop policy if exists "Users can update own avatar"  on storage.objects;
drop policy if exists clips_auth_upload              on storage.objects;

-- 4. SUPER_ADMIN must be a superset of ADMIN. ~30 policies list only ADMIN/MODERATOR.
do $$
declare p record; old_arr text := 'ARRAY[''ADMIN''::text, ''MODERATOR''::text]'; new_arr text := 'ARRAY[''ADMIN''::text, ''MODERATOR''::text, ''SUPER_ADMIN''::text]';
        q text; c text; stmt text;
begin
  for p in select schemaname, tablename, policyname, qual, with_check from pg_policies
           where schemaname in ('public','storage') and (qual like '%'||old_arr||'%' or with_check like '%'||old_arr||'%') loop
    q := replace(p.qual, old_arr, new_arr); c := replace(p.with_check, old_arr, new_arr);
    stmt := format('alter policy %I on %I.%I', p.policyname, p.schemaname, p.tablename);
    if p.qual is not null then stmt := stmt || format(' using (%s)', q); end if;
    if p.with_check is not null then stmt := stmt || format(' with check (%s)', c); end if;
    execute stmt;
  end loop;
end $$;

commit;
