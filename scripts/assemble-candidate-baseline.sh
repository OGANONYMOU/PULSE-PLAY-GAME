#!/usr/bin/env bash
#
# Assembles supabase/migrations/20260101000000_legacy_schema_baseline.sql from
# the reconstructed profiles + the 12 legacy root scripts, in dependency order.
#
# STATUS OF THE OUTPUT: CANDIDATE — IMPLEMENTED, NOT EXECUTED.
#   No PostgreSQL has run this. It exists so `supabase db reset` has a chance of
#   reproducing the schema on a disposable environment where it can finally be
#   tested + repaired. Do NOT push it to any shared/prod DB before a clean
#   double `supabase db reset --no-seed` + `supabase test db` on scratch.
#
# The legacy scripts advertise "Safe to re-run: IF NOT EXISTS / CREATE OR
# REPLACE everywhere", so on an already-migrated production DB this baseline is
# expected to be a near-no-op. That claim is UNVERIFIED here.
set -euo pipefail
cd "$(dirname "$0")/.."

OUT="supabase/migrations/20260101000000_legacy_schema_baseline.sql"

# Dependency order, inferred from file contents + README + cross-references.
# See docs/production-readiness/verification-kit/A1-missing-schema-inventory.md
ORDER=(
  "supabase/_baseline/00_profiles_reconstructed.sql"   # RECONSTRUCTED
  "supabase_migration.sql"                              # profiles ALTERs, games, tournaments, posts, announcements, live_updates
  "supabase_phase1_core_schema.sql"                     # organizers, organizer_members, global_permissions, player_stats, fixtures, standings_snapshots, tournament_staff
  "supabase_extended_migration.sql"                     # clubs, clips, pulsepoints_ledger, gamercred_scores, guides
  "supabase_community_migration.sql"                    # follows, post_*, community_events, content_reports, daily_challenges, moderation_logs
  "supabase_trust_migration.sql"                        # tournament_participants, matches, evidence_objects, disputes, audit_log, outbox_events, game_updates
  "supabase_tournament_engine.sql"                      # tournament_rounds, tournament_admins, match_reports, match_confirmations, tournament_wallet_transactions, leaderboard_entries, tournament_posts + RPCs
  "supabase_missing_rpcs.sql"                           # rejoin_tournament + games column extensions
  "supabase_storage_and_rpcs.sql"                       # storage buckets + admin RPCs
  "supabase_v3_tournament_fixes.sql"                    # participant status constraint, withdraw_from_tournament, audit_logs table
  "supabase_v4_launch_readiness.sql"                    # bracket seeding fix, RLS policies, resolve_stale_disputes
  "supabase_v4_2_permissions.sql"                       # granular permission RPCs
  "supabase_v5_bracket_formats.sql"                     # swiss_standings, group stage, double-elim
)

{
  cat <<'HDR'
-- ============================================================================
-- 20260101000000_legacy_schema_baseline.sql   (ASSEMBLED — DO NOT HAND-EDIT)
-- ----------------------------------------------------------------------------
-- Regenerate with: scripts/assemble-candidate-baseline.sh
--
-- CANDIDATE BASELINE — IMPLEMENTED, NOT EXECUTED.
-- Purpose: give a blank database the pre-Phase-0 schema so `supabase db reset`
-- can run the dated migrations (which ALTER profiles/tournaments/etc. that no
-- migration creates). Built by concatenating the reconstructed profiles table
-- and the 12 legacy root scripts in inferred dependency order.
--
-- KNOWN RISKS (must be resolved during the first scratch `db reset`):
--   * public.profiles is RECONSTRUCTED, not sourced (see _baseline/00_*).
--   * The legacy scripts contain overlapping / historically-superseded policy
--     definitions (last write wins) — a clean reset may surface conflicts.
--   * Ordering among the root scripts is inferred, not documented.
--   * audit_log vs audit_logs and pulsepoints_balances view-vs-table drift is
--     NOT resolved here; the dated + Phase-0..12 migrations handle those.
--
-- If a scratch reset fails, fix THIS assembly (or the order array in the
-- script) and regenerate — do not patch the output by hand.
-- ============================================================================

HDR

  for f in "${ORDER[@]}"; do
    if [[ ! -f "$f" ]]; then echo "-- !! MISSING SOURCE: $f" ; echo "MISSING $f" >&2; continue; fi
    echo ""
    echo "-- ─────────────────────────────────────────────────────────────────────────"
    echo "-- SOURCE: $f"
    echo "-- ─────────────────────────────────────────────────────────────────────────"
    cat "$f"
    echo ""
  done
} > "$OUT"

echo "wrote $OUT ($(wc -l < "$OUT") lines, $(wc -c < "$OUT") bytes)"
echo
echo "NEXT (on a machine with Docker):"
echo "  supabase start"
echo "  supabase db reset --no-seed        # expect failures — fix the assembly, repeat"
echo "  supabase db reset --no-seed        # must be clean + deterministic"
echo "  supabase test db"
echo "  supabase gen types typescript --local > src/types/database.ts"
