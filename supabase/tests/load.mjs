// Builds an in-memory Postgres (PGlite) with Supabase-style roles/auth shims and
// replays the repo's historical SQL. The legacy files do NOT replay cleanly (that is
// the schema drift this suite works around) — failures are tolerated and the test
// fixtures patch the gaps. Remove this once a clean baseline migration exists.
import { PGlite } from '@electric-sql/pglite';
import { uuid_ossp } from '@electric-sql/pglite/contrib/uuid_ossp';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const supabaseDir = path.resolve(here, '..');
export const MIGRATIONS = [
  '20261126000001_security_hardening.sql',
  '20261126000002_storage_and_economy_integrity.sql',
  '20261126000003_legacy_policy_cleanup.sql',
  '20261126000004_schema_drift_fixes.sql',
  '20261126000005_missing_features_and_rpc_guards.sql',
  '20261127000001_phase1_match_room_and_ocr.sql',
  '20261127000002_phase2_reward_shop_and_3bucket_wallet.sql',
  '20261127000003_phase3_multistage_spaces_invites.sql',
  '20261127000004_phase5_gid_divisions_webhooks.sql',
  '20261127000005_revoke_anon_private_tables.sql',
  '20261127000006_audit_remediation_hardening.sql',
  '20261127000007_paystack_sandbox_payments.sql',
  '20261127000008_full_paystack_financial_suite.sql',
  '20261215000003_restore_private_profile_view_access.sql',
  '20261215000004_idempotent_subscription_settlement.sql',
  '20261215000006_participant_seating_guards.sql',
  '20261215000007_restore_feature_grants.sql',
  '20261215000008_match_confirm_state.sql',
  '20261215000009_one_bvn_one_account.sql',
  '20261215000010_admin_profiles_readable.sql',
].map((f) => path.join(supabaseDir, 'migrations', f));

const LEGACY_ORDER = [
  'schema.sql', 'supabase_migration.sql', 'supabase_trust_migration.sql',
  'supabase_phase1_core_schema.sql', 'supabase_extended_migration.sql',
  'supabase_community_migration.sql', 'supabase_storage_and_rpcs.sql',
  'supabase_tournament_engine.sql', 'supabase_missing_rpcs.sql',
  'supabase_v3_tournament_fixes.sql', 'supabase_v4_launch_readiness.sql',
  'supabase_v4_2_permissions.sql', 'supabase_v5_bracket_formats.sql',
].map((f) => path.join(supabaseDir, 'legacy', f));

/** Every migration that predates the hardening migration. */
const priorMigrations = () =>
  fs.readdirSync(path.join(supabaseDir, 'migrations')).sort()
    .filter((f) => f < '20261126')
    .map((f) => path.join(supabaseDir, 'migrations', f));

export async function buildBaseline({ verbose = false } = {}) {
  const db = new PGlite({ extensions: { uuid_ossp, pgcrypto } });
  await db.exec(fs.readFileSync(path.join(here, 'shim.sql'), 'utf8'));
  const failures = [];
  for (const file of [...LEGACY_ORDER, ...priorMigrations()]) {
    try {
      await db.exec(fs.readFileSync(file, 'utf8'));
      if (verbose) console.log('ok  ', path.relative(supabaseDir, file));
    } catch (e) {
      failures.push([path.relative(supabaseDir, file), e.message]);
      if (verbose) console.log('FAIL', path.relative(supabaseDir, file), '->', e.message.slice(0, 140));
    }
  }
  return { db, failures };
}
