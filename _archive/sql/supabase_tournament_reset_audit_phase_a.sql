-- ============================================================================
-- PHASE A: TOURNAMENT DATA RESET — READ-ONLY DEPENDENCY AUDIT
-- ============================================================================
-- Purpose: discover the live schema's tournament-linked tables, foreign keys,
-- cascade behavior, and object types (view vs table) BEFORE any deletion is
-- planned. This script makes NO writes to persistent data. It only creates a
-- session-local TEMP TABLE (dropped automatically when your SQL editor
-- session ends) to collect dynamic row counts.
--
-- HOW TO RUN: paste this whole file into the Supabase SQL Editor and run it.
-- Each numbered section below produces its own result set — copy ALL of them
-- (as text/CSV, doesn't matter) and send them back for Phase B (the actual
-- deletion script) to be generated against your real, live schema.
-- ============================================================================


-- ----------------------------------------------------------------------------
-- 1. FULL FOREIGN KEY GRAPH (public schema)
--    Shows every child->parent FK relationship, including ON DELETE behavior.
--    This is the primary input for computing a safe deletion order — no
--    assumptions from the repo's migration files are used here, this reads
--    the actual live constraints.
-- ----------------------------------------------------------------------------
SELECT
  tc.table_name        AS child_table,
  kcu.column_name       AS fk_column,
  ccu.table_name        AS parent_table,
  ccu.column_name       AS parent_column,
  rc.delete_rule        AS on_delete_behavior,
  tc.constraint_name
FROM information_schema.table_constraints tc
JOIN information_schema.key_column_usage kcu
  ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
JOIN information_schema.constraint_column_usage ccu
  ON tc.constraint_name = ccu.constraint_name AND tc.table_schema = ccu.table_schema
JOIN information_schema.referential_constraints rc
  ON tc.constraint_name = rc.constraint_name AND tc.table_schema = rc.constraint_schema
WHERE tc.constraint_type = 'FOREIGN KEY'
  AND tc.table_schema = 'public'
ORDER BY parent_table, child_table;


-- ----------------------------------------------------------------------------
-- 2. TOURNAMENT-DOMAIN TABLES BY NAME PATTERN (catches tables even if their
--    FK wasn't declared, or was added via a conditional DO $$ IF EXISTS $$
--    block that may not have run in this environment)
-- ----------------------------------------------------------------------------
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_type = 'BASE TABLE'
  AND (
    table_name ILIKE '%tournament%' OR
    table_name ILIKE '%match%'      OR
    table_name ILIKE '%bracket%'    OR
    table_name ILIKE '%fixture%'    OR
    table_name ILIKE '%standing%'   OR
    table_name ILIKE '%dispute%'    OR
    table_name ILIKE '%evidence%'   OR
    table_name ILIKE '%fraud%'      OR
    table_name ILIKE '%rivalry%'    OR
    table_name ILIKE '%organizer%'  OR
    table_name ILIKE '%gamercred%'  OR
    table_name ILIKE '%xp_event%'   OR
    table_name ILIKE '%pulsepoint%' OR
    table_name ILIKE '%wallet%'     OR
    table_name ILIKE '%ledger%'     OR
    table_name ILIKE '%swiss%'
  )
ORDER BY table_name;


-- ----------------------------------------------------------------------------
-- 3. ROW COUNTS for every table found in section 2 (dynamic — works
--    regardless of which tables actually exist in this environment)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  r RECORD;
BEGIN
  DROP TABLE IF EXISTS _audit_row_counts;
  CREATE TEMP TABLE _audit_row_counts (table_name text, row_count bigint);

  FOR r IN
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_type = 'BASE TABLE'
      AND (
        table_name ILIKE '%tournament%' OR
        table_name ILIKE '%match%'      OR
        table_name ILIKE '%bracket%'    OR
        table_name ILIKE '%fixture%'    OR
        table_name ILIKE '%standing%'   OR
        table_name ILIKE '%dispute%'    OR
        table_name ILIKE '%evidence%'   OR
        table_name ILIKE '%fraud%'      OR
        table_name ILIKE '%rivalry%'    OR
        table_name ILIKE '%organizer%'  OR
        table_name ILIKE '%gamercred%'  OR
        table_name ILIKE '%xp_event%'   OR
        table_name ILIKE '%pulsepoint%' OR
        table_name ILIKE '%wallet%'     OR
        table_name ILIKE '%ledger%'     OR
        table_name ILIKE '%swiss%'
      )
  LOOP
    EXECUTE format('INSERT INTO _audit_row_counts SELECT %L, count(*) FROM %I', r.table_name, r.table_name);
  END LOOP;
END $$;

SELECT * FROM _audit_row_counts ORDER BY row_count DESC, table_name;


-- ----------------------------------------------------------------------------
-- 4. INFORMAL LINKAGE — columns named like tournament_id/match_id/etc even
--    on tables that didn't show up via FK or name pattern (e.g. a table
--    storing a tournament_id as plain uuid/text with no constraint at all)
-- ----------------------------------------------------------------------------
SELECT table_name, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND (
    column_name ILIKE '%tournament_id%' OR
    column_name ILIKE '%match_id%'      OR
    column_name ILIKE '%bracket_id%'    OR
    column_name ILIKE '%fixture_id%'    OR
    column_name ILIKE '%dispute_id%'
  )
ORDER BY table_name, column_name;


-- ----------------------------------------------------------------------------
-- 5. OBJECT TYPE CHECK — is pulsepoints_balances currently a VIEW or a TABLE?
--    (Repo history shows it was defined both ways across different migration
--    files — this determines whether Phase B needs to recompute a stored
--    balance column after deleting ledger rows, or whether it's already
--    live-computed and needs no touching.)
-- ----------------------------------------------------------------------------
SELECT
  c.relname AS object_name,
  CASE c.relkind
    WHEN 'r' THEN 'TABLE'
    WHEN 'v' THEN 'VIEW'
    WHEN 'm' THEN 'MATERIALIZED VIEW'
    ELSE c.relkind::text
  END AS object_type
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN (
    'pulsepoints_balances',
    'pulsepoints_ledger',
    'gamercred_scores',
    'xp_events',
    'gamercred_events',
    'tournament_wallet_transactions',
    'user_permissions',
    'global_permissions'
  )
ORDER BY object_name;


-- ----------------------------------------------------------------------------
-- 6. TRIGGERS on any tournament/match-domain table — surfaces any automatic
--    side effects (e.g. something that might update `rivalries`, standings
--    snapshots, or wallet balances behind the scenes) that Phase B needs to
--    account for.
-- ----------------------------------------------------------------------------
SELECT event_object_table, trigger_name, action_timing, event_manipulation, action_statement
FROM information_schema.triggers
WHERE trigger_schema = 'public'
  AND event_object_table IN (
    SELECT table_name FROM information_schema.tables
    WHERE table_schema = 'public'
      AND (
        table_name ILIKE '%tournament%' OR table_name ILIKE '%match%' OR
        table_name ILIKE '%bracket%'    OR table_name ILIKE '%fixture%' OR
        table_name ILIKE '%standing%'   OR table_name ILIKE '%dispute%' OR
        table_name ILIKE '%evidence%'   OR table_name ILIKE '%fraud%' OR
        table_name ILIKE '%rivalry%'    OR table_name ILIKE '%gamercred%' OR
        table_name ILIKE '%pulsepoint%' OR table_name ILIKE '%wallet%' OR
        table_name ILIKE '%ledger%'
      )
  )
ORDER BY event_object_table, trigger_name;


-- ----------------------------------------------------------------------------
-- 7. RPC / FUNCTIONS referencing tournament-domain tables — informational
--    only, so Phase B knows which stored procedures must keep working
--    against an empty (not broken) schema after the reset.
-- ----------------------------------------------------------------------------
SELECT p.proname AS function_name, pg_get_function_identity_arguments(p.oid) AS arguments
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND (
    p.proname ILIKE '%tournament%' OR p.proname ILIKE '%match%' OR
    p.proname ILIKE '%fixture%'    OR p.proname ILIKE '%bracket%' OR
    p.proname ILIKE '%dispute%'    OR p.proname ILIKE '%entry_fee%' OR
    p.proname ILIKE '%checkin%'    OR p.proname ILIKE '%check_in%' OR
    p.proname ILIKE '%withdraw%'
  )
ORDER BY function_name;


-- ----------------------------------------------------------------------------
-- 8. STORAGE — evidence/proof files. Deleting `evidence_objects` DB rows will
--    NOT delete the underlying files in the `match-proofs` storage bucket.
--    This just reports how many objects are there so we can decide whether
--    Phase B needs a follow-up storage cleanup step.
-- ----------------------------------------------------------------------------
SELECT count(*) AS match_proofs_object_count
FROM storage.objects
WHERE bucket_id = 'match-proofs';

-- ============================================================================
-- END OF AUDIT. Please copy every result set above and send it back.
-- ============================================================================
