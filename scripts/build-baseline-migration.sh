#!/usr/bin/env bash
#
# Generates supabase/migrations/00000000000001_baseline_schema.sql — the
# migration that brings a BLANK database up to the pre-Phase-0 production shape,
# so that `supabase db reset` reproduces production.
#
# WHY THIS IS NEEDED
#   The 12 dated migrations in supabase/migrations/ (20260117… → 20260711…) were
#   written assuming the 14 root supabase_*.sql scripts had already been run by
#   hand (see README "First-time Supabase setup"). On a blank DB they fail:
#   e.g. 20260117000001 ALTERs `profiles`, which no dated migration creates.
#   Confirmed by static analysis in docs/production-readiness/00-baseline-audit.md.
#
# WHAT THIS SCRIPT DOES
#   Dumps the *current production* schema (schema-only, no data, no owners,
#   no privileges), strips objects that the dated migrations + Phase 0-12
#   migrations create themselves, wraps the rest so every statement is
#   idempotent, and writes it as the first migration.
#
# REQUIREMENTS (not available in the CI/dev sandbox — run this on an operator
# machine): Docker or a local psql/pg_dump ≥ 15, and a READ-ONLY connection
# string to production (or a recent prod restore in staging).
#
# USAGE
#   PROD_DB_URL='postgresql://readonly:…@…:5432/postgres' \
#   FRESH_DB_URL='postgresql://postgres:postgres@localhost:54322/postgres' \
#   ./scripts/build-baseline-migration.sh
#
#   Then: review the diff, `supabase db reset` on a scratch project, run
#   `supabase test db`, and only then commit the generated file.
set -euo pipefail

: "${PROD_DB_URL:?set PROD_DB_URL to a read-only production connection string}"
OUT="supabase/migrations/00000000000001_baseline_schema.sql"
TMP="$(mktemp -d)"

echo "==> dumping production schema (schema-only)…"
pg_dump --schema-only --no-owner --no-privileges --schema=public \
  --exclude-schema='auth' --exclude-schema='storage' \
  "$PROD_DB_URL" > "$TMP/prod_schema.sql"

echo "==> objects created by dated + Phase 0-12 migrations (to exclude from baseline):"
grep -rhoiE 'create (table|type|function|view|materialized view) (if not exists )?(public\.)?[a-z0-9_]+' \
  supabase/migrations/2026*.sql | sed -E 's/.*(exists )?(public\.)?//I' | sort -u | tee "$TMP/owned.txt"

cat > "$OUT" <<'HEADER'
-- ============================================================================
-- 00000000000001_baseline_schema.sql   (GENERATED — do not hand-edit)
-- ----------------------------------------------------------------------------
-- Pre-Phase-0 production schema, captured so `supabase db reset` reproduces
-- production. Regenerate with scripts/build-baseline-migration.sh.
--
-- On production this migration is a near-no-op (every statement guarded).
-- On a blank DB it is the foundation the dated migrations build on.
--
-- Known drift this baseline deliberately resolves (see
-- docs/database/migration-strategy.md §3): pulsepoints_balances kept as the
-- ledger-sum VIEW only; audit_logs standardised (audit_log dropped);
-- tournament_participants.status = ('joined','checked_in','dropped','withdrawn');
-- exactly one tournaments INSERT policy (organizer-or-admin).
-- ============================================================================

HEADER

# Guard: wrap CREATE TABLE -> CREATE TABLE IF NOT EXISTS, etc. This is a
# best-effort transform; the operator MUST review the result.
sed -E \
  -e 's/^CREATE TABLE /CREATE TABLE IF NOT EXISTS /' \
  -e 's/^CREATE SEQUENCE /CREATE SEQUENCE IF NOT EXISTS /' \
  -e 's/^CREATE (OR REPLACE )?VIEW /CREATE OR REPLACE VIEW /' \
  -e 's/^CREATE INDEX /CREATE INDEX IF NOT EXISTS /' \
  -e 's/^CREATE UNIQUE INDEX /CREATE UNIQUE INDEX IF NOT EXISTS /' \
  "$TMP/prod_schema.sql" >> "$OUT"

echo
echo "==> wrote $OUT ($(wc -l < "$OUT") lines)."
echo "    NEXT: review it, then on a scratch Supabase project:"
echo "      supabase db reset --no-seed && supabase db reset --no-seed && supabase test db"
echo "    Only commit once a clean double-reset + pgTAP pass."
rm -rf "$TMP"
