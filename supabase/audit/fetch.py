import json, subprocess, sys
def q(sql):
    r = subprocess.run(['supabase','db','query','--linked',sql],capture_output=True,text=True)
    out = r.stdout
    try: return json.loads(out)['rows']
    except Exception: sys.exit('FAIL: '+sql[:80]+'\n'+out[:300]+r.stderr[-300:])
S = {}
S['enums'] = q("select t.typname, array_agg(e.enumlabel order by e.enumsortorder) labels from pg_type t join pg_enum e on e.enumtypid=t.oid join pg_namespace n on n.oid=t.typnamespace where n.nspname='public' group by 1")
S['columns'] = q("select c.relname tbl, a.attnum, a.attname col, format_type(a.atttypid,a.atttypmod) typ, a.attnotnull nn, pg_get_expr(d.adbin,d.adrelid) dflt, a.attgenerated gen from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum where n.nspname='public' and c.relkind in ('r','p') and a.attnum>0 and not a.attisdropped order by c.relname, a.attnum")
S['constraints'] = q("select c.relname tbl, con.conname, con.contype, pg_get_constraintdef(con.oid) def from pg_constraint con join pg_class c on c.oid=con.conrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' order by case con.contype when 'p' then 0 when 'u' then 1 when 'c' then 2 else 3 end, 1, 2")
S['indexes'] = q("select indexdef from pg_indexes where schemaname='public' and indexname not in (select conname from pg_constraint) order by 1")
S['rls'] = q("select c.relname, c.relrowsecurity rls, c.relforcerowsecurity frc from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p')")
S['policies'] = q("select schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check from pg_policies where schemaname in ('public','storage') order by 1,2,3")
S['functions'] = q("select p.proname, pg_get_functiondef(p.oid) def from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind in ('f','p') order by 1, p.oid")
S['triggers'] = q("select pg_get_triggerdef(t.oid) def from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and not t.tgisinternal order by 1")
S['views'] = q("select c.relname, pg_get_viewdef(c.oid,true) def, c.relkind, coalesce(c.reloptions,'{}') opts from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('v','m') order by 1")
S['table_grants'] = q("select table_name, grantee, string_agg(privilege_type, ',' order by privilege_type) privs from information_schema.role_table_grants where table_schema='public' and grantee in ('anon','authenticated','service_role') group by 1,2 order by 1,2")
S['fn_grants'] = q("select p.proname, pg_get_function_identity_arguments(p.oid) args, p.prosecdef definer, array_remove(array[case when has_function_privilege('anon',p.oid,'EXECUTE') then 'anon' end, case when has_function_privilege('authenticated',p.oid,'EXECUTE') then 'authenticated' end],null) execs, p.proconfig from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f' order by 1")
S['buckets'] = q("select id, name, public, file_size_limit, allowed_mime_types from storage.buckets order by 1")
S['pub_realtime'] = q("select schemaname, tablename from pg_publication_tables where pubname='supabase_realtime' order by 2")
S['auth_triggers'] = q("select pg_get_triggerdef(t.oid) def from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='auth' and not t.tgisinternal")
S['extensions'] = q("select extname from pg_extension order by 1")
json.dump(S, open('supabase/audit/.work/schema.json','w'), indent=1)
print({k: len(v) for k, v in S.items()})
