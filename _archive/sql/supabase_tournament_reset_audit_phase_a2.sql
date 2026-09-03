-- ============================================================================
-- PHASE A-2: SUPPLEMENTAL READ-ONLY AUDIT
-- Run each section separately, same as Phase A. Still zero writes.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Row counts for FK-confirmed tournament children that the name-pattern
--    search in Phase A missed (they don't have "tournament"/"match" etc in
--    their table name, but ARE CASCADE children of tournaments.id per the
--    FK graph you already sent).
-- ----------------------------------------------------------------------------
SELECT 'br_scoring_configs' AS table_name, count(*) AS row_count FROM br_scoring_configs
UNION ALL
SELECT 'leaderboard_entries', count(*) FROM leaderboard_entries
UNION ALL
SELECT 'live_updates', count(*) FROM live_updates
UNION ALL
SELECT 'player_stats', count(*) FROM player_stats;


-- ----------------------------------------------------------------------------
-- 2. Full definition of the award_gamercred function (exists live, not in
--    any repo migration file — need its exact logic to know how xp_events
--    rows map to tournament/match activity, and how profiles.xp /
--    profiles.gamercred_score / profiles.level get updated so we can
--    correctly decrement them after deleting tournament-linked xp_events).
-- ----------------------------------------------------------------------------
SELECT pg_get_functiondef(p.oid) AS function_source
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND p.proname = 'award_gamercred';


-- ----------------------------------------------------------------------------
-- 3. Sample xp_events rows (event_type + meta) to see what they actually
--    look like today, esp. whether meta contains a tournament_id/match_id
--    we can filter on.
-- ----------------------------------------------------------------------------
SELECT id, user_id, event_type, xp_gained, meta, created_at
FROM xp_events
ORDER BY created_at DESC
LIMIT 20;


-- ----------------------------------------------------------------------------
-- 4. Confirm columns actually on `profiles` relevant to GamerCred/PulsePoints
--    display (gamercred_score, xp, level) — repo code reads these but no
--    repo migration file defines them, confirming they were added live.
-- ----------------------------------------------------------------------------
SELECT column_name, data_type, column_default
FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'profiles'
  AND column_name IN ('gamercred_score', 'xp', 'level');


-- ----------------------------------------------------------------------------
-- 5. Full definition of the award_join_points trigger function, and
--    update_organizer_stats / sync_tournament_player_count / upsert_fixture_standing
--    (these already showed up as triggers in Phase A section 6 — need their
--    bodies to know exactly what they touch so Phase B doesn't leave any of
--    them in an inconsistent state, e.g. organizer stat counters).
-- ----------------------------------------------------------------------------
SELECT p.proname AS function_name, pg_get_functiondef(p.oid) AS function_source
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'award_join_points',
    'update_organizer_stats',
    'sync_tournament_player_count',
    'upsert_fixture_standing'
  );

-- ============================================================================
-- END OF SUPPLEMENTAL AUDIT.
-- ============================================================================
