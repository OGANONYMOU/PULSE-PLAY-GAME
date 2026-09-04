#!/usr/bin/env node
// Launch-readiness gate. Verifies everything checkable from the repo/environment
// WITHOUT a database or payment provider. Never prints secret values.
//
//   node scripts/readiness-check.mjs                # informational matrix, exit 0
//   node scripts/readiness-check.mjs --beta         # exit 1 if any beta blocker fails
//   node scripts/readiness-check.mjs --real-money   # exit 1 if any real-money blocker fails (expected to fail now)

import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { join } from 'node:path';

const MODE = process.argv.includes('--real-money') ? 'real-money'
  : process.argv.includes('--beta') ? 'beta' : 'info';
const ROOT = process.cwd();

const rows = [];
const add = (name, status, detail, gate) => rows.push({ name, status, detail, gate });
// status: PASS | FAIL | SKIP-UNVERIFIED | WARN
// gate:   'beta' | 'real-money' | null  (which mode this row can fail)

// ---- 1. static migration analysis ----------------------------------------
try {
  execSync('node scripts/analyze-migrations.mjs', { stdio: 'pipe' });
  add('migration static analysis', 'PASS', '0 errors', 'beta');
} catch (e) {
  add('migration static analysis', 'FAIL', (e.stdout?.toString() || '').split('\n').filter(l => l.startsWith('ERROR')).slice(0, 3).join(' | '), 'beta');
}

// ---- 2. no stray root SQL ------------------------------------------------
const stray = readdirSync(ROOT).filter((f) => f.endsWith('.sql') && !/^supabase_/.test(f));
add('no stray root .sql', stray.length ? 'FAIL' : 'PASS', stray.join(', ') || 'clean', 'beta');

// ---- 3. kill-switch + operating-mode defaults --------------------------
const ks = existsSync('supabase/migrations/20260904000000_platform_kill_switch.sql')
  ? readFileSync('supabase/migrations/20260904000000_platform_kill_switch.sql', 'utf8') : '';
const om = existsSync('supabase/migrations/20260904001300_phase12_operating_mode.sql')
  ? readFileSync('supabase/migrations/20260904001300_phase12_operating_mode.sql', 'utf8') : '';
const seedsAllOff = /'real_money_enabled',\s*false/.test(ks)
  && /'pp_purchase_enabled',\s*false/.test(ks)
  && /'pp_redemption_enabled',\s*false/.test(ks)
  && /'paid_registration_enabled',\s*false/.test(ks);
add('money flags seed OFF', seedsAllOff ? 'PASS' : 'FAIL', seedsAllOff ? 'kill-switch seeds every money flag false' : 'a money flag is not seeded false', 'beta');
const modeOff = /'operating_mode_real_money',\s*false/.test(om);
add('operating mode seeds PLAY_MONEY', modeOff ? 'PASS' : 'FAIL', modeOff ? 'operating_mode_real_money=false' : 'missing / not false', 'beta');
const doubleGate = /operating_mode_real_money[\s\S]{0,200}real_money_enabled/.test(om) || /real_money_enabled[\s\S]{0,200}operating_mode_real_money/.test(om);
add('platform_flag() double-gates money keys', doubleGate ? 'PASS' : 'FAIL', doubleGate ? 'requires operating_mode + real_money + key' : 'single gate only', 'real-money');
add('paid-tournament creation blocked in PLAY_MONEY', /trg_tournaments_block_paid/.test(om) ? 'PASS' : 'FAIL', 'trigger tournaments_block_paid_in_play_money', 'beta');

// ---- 4. candidate baseline is still marked unexecuted -----------------
const bf = 'supabase/migrations/20260101000000_legacy_schema_baseline.sql';
if (existsSync(bf)) {
  const marked = /CANDIDATE BASELINE — IMPLEMENTED, NOT EXECUTED/.test(readFileSync(bf, 'utf8'));
  add('baseline: db-reproducibility', 'SKIP-UNVERIFIED',
    marked ? 'candidate assembled, never executed — needs a scratch db reset (B1)' : 'baseline present without safety header!',
    null);
} else {
  add('baseline: db-reproducibility', 'SKIP-UNVERIFIED', 'no baseline migration — db reset will fail (B1)', null);
}

// ---- 5. frontend build/typecheck (fast) ------------------------------
for (const [name, cmd] of [['typecheck', 'npm run -s typecheck'], ['lint', 'npm run -s lint']]) {
  try { execSync(cmd, { stdio: 'pipe' }); add(name, 'PASS', '', 'beta'); }
  catch { add(name, 'FAIL', 'see `' + cmd + '`', 'beta'); }
}

// ---- 6. env var presence (names only) --------------------------------
const need = {
  beta: ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY'],
  'real-money': ['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'VITE_SITE_URL', 'PAYSTACK_SECRET_KEY', 'APP_ORIGIN'],
};
for (const v of need['real-money']) {
  const present = !!process.env[v];
  const gate = need.beta.includes(v) ? 'beta' : 'real-money';
  add(`env ${v}`, present ? 'PASS' : (gate === 'beta' ? 'WARN' : 'FAIL'), present ? 'set' : 'not set in this environment', gate);
}

// ---- 7. blocker manifest -------------------------------------------
let manifest = null;
try { manifest = JSON.parse(readFileSync('docs/production-readiness/blockers.json', 'utf8')); }
catch { add('blocker manifest', 'FAIL', 'blockers.json missing or invalid', 'beta'); }
if (manifest) {
  const open = manifest.blockers.filter((b) => b.status === 'open' || b.status === 'implemented_unverified' || b.status === 'external_dependency');
  const betaP0 = open.filter((b) => b.blocks_beta && b.severity === 'P0');
  const rmOpen = open.filter((b) => b.blocks_real_money);
  add('blocker manifest', 'PASS', `${manifest.blockers.length} tracked, ${open.length} unresolved`, null);
  add('P0 blockers gating BETA', betaP0.length ? 'FAIL' : 'PASS', betaP0.map((b) => b.id).join(', ') || 'none', 'beta');
  add('blockers gating REAL MONEY', rmOpen.length ? 'FAIL' : 'PASS', rmOpen.map((b) => b.id).join(', ') || 'none', 'real-money');
}

// ---- render -------------------------------------------------------
const pad = (s, n) => (s + ' '.repeat(n)).slice(0, n);
console.log(`\nPulsePlay readiness — mode: ${MODE.toUpperCase()}\n`);
console.log(pad('CHECK', 42) + pad('STATUS', 18) + 'DETAIL');
console.log('-'.repeat(100));
for (const r of rows) console.log(pad(r.name, 42) + pad(r.status, 18) + (r.detail || ''));

const failing = rows.filter((r) => {
  if (r.status !== 'FAIL') return false;
  if (MODE === 'info') return false;
  if (MODE === 'beta') return r.gate === 'beta';
  return r.gate === 'beta' || r.gate === 'real-money';
});
console.log('-'.repeat(100));
if (MODE === 'info') { console.log('informational run — no gate applied'); process.exit(0); }
if (failing.length) {
  console.log(`\n${MODE.toUpperCase()} GATE: FAIL (${failing.length}) — ` + failing.map((f) => f.name).join('; '));
  process.exit(1);
}
console.log(`\n${MODE.toUpperCase()} GATE: PASS`);
process.exit(0);
