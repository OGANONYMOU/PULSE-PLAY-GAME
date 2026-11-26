import json
S=json.load(open('supabase/audit/.work/schema.json'))
o=['set check_function_bodies=off;','set client_min_messages=warning;']
qi=lambda s:'"'+s.replace('"','""')+'"'
from collections import OrderedDict
tabs=OrderedDict()
for c in S['columns']: tabs.setdefault(c['tbl'],[]).append(c)
import re
seqs=sorted({m.group(1) for c in S['columns'] if c['dflt'] for m in [re.search(r"nextval\('([^']+)'",c['dflt'])] if m})
for q_ in seqs: o.append(f"create sequence if not exists {q_ if '.' in q_ else 'public.'+q_};")
for t,cols in tabs.items():
    lines=[]
    for c in cols:
        l=f"  {qi(c['col'])} {c['typ']}"
        if c['gen']=='s': l+=f" generated always as ({c['dflt']}) stored"
        elif c['dflt'] is not None: l+=f" default {c['dflt']}"
        if c['nn']: l+=' not null'
        lines.append(l)
    o.append(f"create table public.{qi(t)} (\n"+",\n".join(lines)+"\n);")
for k in 'pu':
    for c in S['constraints']:
        if c['contype']==k: o.append(f"alter table public.{qi(c['tbl'])} add constraint {qi(c['conname'])} {c['def']};")
for c in S['constraints']:
    if c['contype']=='c': o.append(f"alter table public.{qi(c['tbl'])} add constraint {qi(c['conname'])} {c['def']};")
for c in S['constraints']:
    if c['contype']=='f': o.append(f"alter table public.{qi(c['tbl'])} add constraint {qi(c['conname'])} {c['def']};")
for i in S['indexes']: o.append(i['indexdef']+';')
for f in S['functions']: o.append(f['def'].rstrip().rstrip(';')+';')
for v in S['views']:
    kw='materialized view' if v['relkind']=='m' else 'view'
    opt=''
    if v['opts'] and v['opts']!='{}':
        opt=' with ('+','.join(v['opts'] if isinstance(v['opts'],list) else [v['opts']])+')'
    o.append(f"create {kw} public.{qi(v['relname'])}{opt} as {v['def'].rstrip().rstrip(';')};")
for t in S['triggers']: o.append(t['def']+';')
for r in S['rls']:
    if r['rls']: o.append(f"alter table public.{qi(r['relname'])} enable row level security;")
    if r['frc']: o.append(f"alter table public.{qi(r['relname'])} force row level security;")
def roles(r):
    if isinstance(r,str): r=[x for x in r.strip('{}').split(',') if x]
    return ', '.join(x if x=='public' else x for x in r) or 'public'
for p in S['policies']:
    s=f"create policy {qi(p['policyname'])} on {p['schemaname']}.{qi(p['tablename'])} as {p['permissive'].lower()} for {p['cmd'].lower()} to {roles(p['roles'])}"
    if p['qual']: s+=f" using ({p['qual']})"
    if p['with_check']: s+=f" with check ({p['with_check']})"
    o.append(s+';')
for g in S['table_grants']:
    o.append(f"grant {g['privs']} on public.{qi(g['table_name'])} to {g['grantee']};")
open('supabase/audit/.work/baseline.sql','w').write('\n'.join(o)+'\n')
print(len(o),'statements;', len(tabs),'tables')
