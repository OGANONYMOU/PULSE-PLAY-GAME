#!/usr/bin/env node
// Static analysis of the Supabase migration set. NOT a substitute for
// `supabase db reset` against a real Postgres — it catches avoidable errors
// before the first staging run.
//
//   node scripts/analyze-migrations.mjs            # lint; exit 1 on any ERROR
//   node scripts/analyze-migrations.mjs --inventory
//
// Checks: dup timestamps; table/function referenced before creation (across the
// ordered chain); SECURITY DEFINER without SET search_path; money tables
// granting write to anon/authenticated; destructive ops; stray root .sql.

import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.cwd();
const MIG_DIR = join(ROOT, 'supabase/migrations');
const INVENTORY = process.argv.includes('--inventory');

const errors = [];
const warnings = [];
const seenNoCreate = new Set();
const E = (m) => errors.push(m);
const W = (m) => warnings.push(m);

const files = readdirSync(MIG_DIR).filter((f) => f.endsWith('.sql')).sort();
if (files.length === 0) { console.error('no migrations found'); process.exit(1); }

// Known table universe: everything CREATEd by a migration or a legacy root script.
const legacyTables = new Set();
for (const f of readdirSync(ROOT).filter((x) => /^supabase_.*\.sql$/.test(x))) {
  const t = readFileSync(join(ROOT, f), 'utf8').replace(/--[^\n]*/g, '');
  for (const m of t.matchAll(/create table (?:if not exists )?(?:public\.)?"?([a-z0-9_]+)"?/gi)) legacyTables.add(m[1].toLowerCase());
}
const migTablesAll = new Set();
for (const f of files) {
  const t = readFileSync(join(MIG_DIR, f), 'utf8').replace(/--[^\n]*/g, '');
  for (const m of t.matchAll(/create table (?:if not exists )?(?:public\.)?"?([a-z0-9_]+)"?/gi)) migTablesAll.add(m[1].toLowerCase());
}
const knownTables = new Set([...legacyTables, ...migTablesAll]);

// 1. duplicate timestamps
const seen = new Map();
for (const f of files) {
  const ts = f.slice(0, 14);
  if (!/^\d{14}$/.test(ts)) { W(`migration not <14-digit>_name.sql: ${f}`); continue; }
  if (seen.has(ts)) E(`duplicate migration timestamp ${ts}: ${seen.get(ts)} and ${f}`);
  seen.set(ts, f);
}

// 2. stray root SQL (must be archived or under supabase/)
for (const f of readdirSync(ROOT)) {
  if (f.endsWith('.sql') && !f.startsWith('supabase_')) W(`stray root .sql: ${f}`);
}
if (existsSync(join(ROOT, '_archive/sql'))) { /* ok, archived */ }
const rootLegacy = readdirSync(ROOT).filter((f) => /^supabase_.*\.sql$/.test(f));
if (rootLegacy.length) {
  W(`${rootLegacy.length} legacy supabase_*.sql still in repo root — archive once the baseline is dump-derived (A3)`);
}

// 3. build creation order; flag reference-before-create
const created = { table: new Set(), func: new Set(), view: new Set(), type: new Set() };
const re = {
  table: /create table (?:if not exists )?(?:public\.)?"?([a-z0-9_]+)"?/gi,
  view: /create (?:or replace )?(?:materialized )?view (?:public\.)?"?([a-z0-9_]+)"?/gi,
  type: /create type (?:public\.)?"?([a-z0-9_]+)"?/gi,
  func: /create (?:or replace )?function (?:public\.)?"?([a-z0-9_]+)"?\s*\(/gi,
  refTable: /(?:from|join|references|insert into|update|delete from|alter table(?: if exists)?(?: only)?)\s+(?:public\.)?"?([a-z0-9_]+)"?/gi,
};
// tables we know Supabase provides + tokens that are never a table in ref position
const PROVIDED = new Set([
  'users', 'objects', 'buckets', 'schema_migrations', 'audit_log_entries', 'identities', 'sessions',
  'public', 'authenticated', 'anon', 'service_role', 'current_user', 'session_user', 'postgres',
]);
// the Phase 1 hardening migration pins search_path on every pre-existing
// SECURITY DEFINER function via a pg_proc loop; legacy funcs without it inline
// are a WARN, not an ERROR.
const SEARCHPATH_FIXER = '20260904000100';

const MONEY_TABLES = new Set([
  'pulsepoints_ledger', 'pulsepoints_balances', 'tournament_wallet_transactions',
  'ledger_accounts', 'ledger_transactions', 'ledger_entries', 'payments',
  'payment_events', 'payout_requests', 'platform_flags', 'ops_config',
  'kyc_status', 'ledger_backfill_review',
]);

for (const f of files) {
  const sql = readFileSync(join(MIG_DIR, f), 'utf8');
  const noComments = sql.replace(/--[^\n]*/g, '');

  // record creations
  for (const k of ['table', 'view', 'type', 'func']) {
    for (const m of noComments.matchAll(re[k])) created[k].add(m[1].toLowerCase());
  }

  // 3a. reference-before-create — only for tokens that are REAL known tables.
  for (const m of noComments.matchAll(re.refTable)) {
    const t = m[1].toLowerCase();
    if (PROVIDED.has(t) || t.startsWith('pg_') || t.startsWith('information_')) continue;
    if (!knownTables.has(t)) continue;              // English word / plpgsql var / catalog — ignore
    if (created.table.has(t) || created.view.has(t)) continue;
    if (migTablesAll.has(t)) {
      E(`${f}: references public.${t} before it is created (a later migration creates it)`);
    } else if (!seenNoCreate.has(t)) {
      seenNoCreate.add(t);
      W(`public.${t} referenced by migrations but created only by a legacy root script — needs the baseline (A1)`);
    }
  }

  // 3b. INTRA-FILE ordering — a CREATE TABLE whose FK target is created LATER
  //     in the SAME file. (A FK to a table created by an EARLIER file is fine.)
  //     Catches assembly-order bugs in the concatenated legacy baseline.
  {
    const thisFileCreates = new Set(
      [...noComments.matchAll(/create table (?:if not exists )?(?:public\.)?"?([a-z0-9_]+)"?/gi)].map((m) => m[1].toLowerCase()),
    );
    const createdSoFar = new Set();
    for (const stmt of noComments.split(/;\s*(?:\n|$)/)) {
      const cm = /create table (?:if not exists )?(?:public\.)?"?([a-z0-9_]+)"?/i.exec(stmt);
      if (!cm) continue;
      for (const rm of stmt.matchAll(/references\s+(?:public\.)?"?([a-z0-9_]+)"?/gi)) {
        const target = rm[1].toLowerCase();
        if (target === cm[1].toLowerCase()) continue;
        if (thisFileCreates.has(target) && !createdSoFar.has(target)) {
          E(`${f}: public.${cm[1].toLowerCase()} FK -> public.${target}, which this file creates LATER (reorder)`);
        }
      }
      createdSoFar.add(cm[1].toLowerCase());
    }
  }

  // 4. SECURITY DEFINER without SET search_path
  const defs = [...noComments.matchAll(/create (?:or replace )?function\s+(?:public\.)?"?([a-z0-9_]+)"?[\s\S]*?\blanguage\b[\s\S]*?(?=\$\$|\bas\b)/gi)];
  for (const d of defs) {
    const body = d[0];
    if (/security\s+definer/i.test(body) && !/set\s+search_path/i.test(body)) {
      const ts = f.slice(0, 14);
      if (ts >= SEARCHPATH_FIXER) E(`${f}: SECURITY DEFINER function ${d[1]}() has no SET search_path`);
      else W(`${f}: legacy SECURITY DEFINER ${d[1]}() has no inline SET search_path (pinned at migrate-time by ${SEARCHPATH_FIXER})`);
    }
  }

  // 5. money tables granting write to anon/authenticated (grant … not revoke)
  for (const m of noComments.matchAll(/grant\s+([a-z, ]+?)\s+on\s+(?:table\s+)?(?:public\.)?"?([a-z0-9_]+)"?\s+to\s+([a-z_, ]+)/gi)) {
    const [priv, tbl, roles] = [m[1].toLowerCase(), m[2].toLowerCase(), m[3].toLowerCase()];
    if (MONEY_TABLES.has(tbl) && /(insert|update|delete|all)/.test(priv) && /(anon|authenticated)/.test(roles)) {
      E(`${f}: grants write (${priv.trim()}) on money table public.${tbl} to ${roles.trim()}`);
    }
  }
  // 5b. permissive write RLS policy on a money table
  for (const m of noComments.matchAll(/create policy[\s\S]{0,400}?on\s+(?:public\.)?"?([a-z0-9_]+)"?\s+for\s+(all|insert|update|delete)[\s\S]{0,200}?(with check|using)\s*\(([\s\S]{0,120}?)\)/gi)) {
    const [tbl, cmd, , expr] = [m[1].toLowerCase(), m[2].toLowerCase(), m[3], m[4]];
    if (MONEY_TABLES.has(tbl) && /auth\.uid\(\)\s*=\s*[a-z_]*user_id/i.test(expr)) {
      W(`${f}: money table public.${tbl} has a self-scoped ${cmd} policy (${expr.trim()}) — confirm this is a lock-down override, not a hole`);
    }
  }

  // 6. destructive ops
  for (const m of noComments.matchAll(/\b(drop\s+table|truncate)\b\s+(?:if exists\s+)?(?:public\.)?"?([a-z0-9_]+)"?/gi)) {
    W(`${f}: destructive: ${m[1]} ${m[2]}`);
  }
  if (/\bdelete\s+from\s+(?:public\.)?[a-z0-9_."]+\s*;/i.test(noComments)) {
    W(`${f}: DELETE FROM <table>; with no WHERE`);
  }
}

if (INVENTORY) {
  console.log('created tables:', [...created.table].sort().join(', '));
  console.log('\ncreated functions:', [...created.func].sort().join(', '));
  console.log('\ncreated views:', [...created.view].sort().join(', '));
  process.exit(0);
}

for (const w of warnings) console.log('WARN  ' + w);
for (const e of errors) console.log('ERROR ' + e);
console.log(`\n${files.length} migrations · ${errors.length} error(s) · ${warnings.length} warning(s)`);
process.exit(errors.length ? 1 : 0);
