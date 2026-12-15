-- Read-only security audit. Run in the Supabase SQL editor before AND after a migration.

-- 1. Write policies that allow anything (should be empty)
select schemaname, tablename, policyname, cmd, qual, with_check
from pg_policies
where schemaname = 'public'
  and cmd in ('INSERT','UPDATE','DELETE','ALL')
  and (coalesce(with_check,'') in ('true','(true)') or (cmd <> 'INSERT' and qual in ('true','(true)')));

-- 2. Functions the anon role can execute (should be only the documented allowlist)
select p.proname from pg_proc p
where p.pronamespace = 'public'::regnamespace and p.prokind = 'f'
  and has_function_privilege('anon', p.oid, 'execute');

-- 3. SECURITY DEFINER functions without a pinned search_path (should be empty)
select p.proname from pg_proc p
where p.pronamespace = 'public'::regnamespace and p.prosecdef
  and not exists (select 1 from unnest(coalesce(p.proconfig,'{}')) c where c like 'search_path=%');

-- 4. Can anon/authenticated read PII columns of profiles? (should be false)
select has_column_privilege('anon','public.profiles','email','select')          as anon_email,
       has_column_privilege('authenticated','public.profiles','phone','select') as auth_phone;

-- 5. Public tables without RLS (should be empty)
select c.relname from pg_class c
where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and not c.relrowsecurity;
