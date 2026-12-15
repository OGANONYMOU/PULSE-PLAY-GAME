#!/usr/bin/env bash
# Applies the security/feature release to the linked Supabase project, in order, and verifies it.
#   ./supabase/release/apply.sh --dry-run     show the plan, change nothing
#   ./supabase/release/apply.sh               apply (asks you to confirm the project and your backup)
# Why not `supabase db push`: production's migration history is not the repo's, so push would try to re-run
# earlier files that conflict with production's schema. This applies exactly the files below instead.
set -euo pipefail
cd "$(dirname "$0")/../.."

PROJECT_REF="vtvxbqxvbfbsnccraewq"
TARGET="${TARGET:-linked}"                      # linked = the real project; local = the test replica (used by the test suite)
MIGS=(
  20261215000001_clip_reposts
  20261215000002_enable_required_realtime
  20260711000001_fix_tournament_staff_rls_recursion
  20260711000002_fix_audit_logs_schema_drift
  20260711000003_fix_profiles_gamercred_and_moderation_columns
  20260711000004_fix_disputes_schema_and_organizer_panel_embeds
  20260711000005_add_br_scoring_configs
  20260711000006_add_matches_score_details
  20261126000001_security_hardening
  20261215000003_restore_private_profile_view_access
  20261215000004_idempotent_subscription_settlement
  20261126000002_storage_and_economy_integrity
  20261126000003_legacy_policy_cleanup
  20261126000004_schema_drift_fixes
  20261126000005_missing_features_and_rpc_guards
)
# Old repo migrations production never ran. They do not apply to production's real schema (they fail on missing
# columns) and 20261126000005 re-creates what the app needs from them. They are only recorded in the history so
# a future `supabase db push` sees them as accounted for.
SUPERSEDED=(
  20260117000001_admin_system_upgrade
  20260515000001_clips_gamercred
  20260515000002_game_hubs
  20260515000003_rivalries
  20260622000001_tournament_system
  20260623000001_br_tournament_enhancements
)

sql_file() { # run a SQL file as ONE transaction; print output only if it fails
  if [ "$TARGET" = local ]; then
    local out
    if out=$(DOCKER_HOST="unix://$HOME/.colima/default/docker.sock" docker exec -i -e PGPASSWORD=pp-local-only pp-db \
        env PGOPTIONS='-c client_min_messages=warning' psql -h 127.0.0.1 -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -1 -q < "$1" 2>&1); then
      return 0
    else
      echo; echo "$out" | tail -15; return 1
    fi
  else
    supabase db query --linked -f "$1" >/dev/null
  fi
}
sql_text() { # run a short statement, print the rows
  if [ "$TARGET" = local ]; then
    DOCKER_HOST="unix://$HOME/.colima/default/docker.sock" docker exec -i -e PGPASSWORD=pp-local-only pp-db \
      psql -h 127.0.0.1 -U supabase_admin -d postgres -tA -c "$1"
  else
    supabase db query --linked -o csv "$1" | tail -n +2
  fi
}

echo "Target: $TARGET   Project: $PROJECT_REF"
if [ "$TARGET" = linked ]; then
  linked="$(cat supabase/.temp/project-ref 2>/dev/null || true)"
  [ "$linked" = "$PROJECT_REF" ] || { echo "Not linked to $PROJECT_REF (linked: '${linked:-none}'). Run: supabase link --project-ref $PROJECT_REF"; exit 1; }
fi

echo; echo "Plan: apply ${#MIGS[@]} files in order:"; printf '  %s.sql\n' "${MIGS[@]}"
echo "Then record ${#SUPERSEDED[@]} superseded files in the history, then run verify.sql."
[ "${1:-}" = "--dry-run" ] && { echo; echo "(dry run: nothing changed)"; exit 0; }

[ "$TARGET" = local ] && sql_text "create schema if not exists supabase_migrations; create table if not exists supabase_migrations.schema_migrations(version text primary key, statements text[], name text);" >/dev/null

already="$(sql_text "select string_agg(version, ',') from supabase_migrations.schema_migrations where version in ($(printf "'%s'," "${MIGS[@]%%_*}" | sed 's/,$//'))" || true)"
[ -z "$already" ] || { echo "Already recorded as applied: $already. Refusing to run twice."; exit 1; }

if [ "$TARGET" = linked ]; then
  echo
  echo "This changes the LIVE database ($PROJECT_REF). Before continuing you must have a backup:"
  echo "  Supabase Dashboard -> Database -> Backups (confirm a recent backup, or take a manual one) and note the time."
  read -r -p "Type the project ref to confirm: " a; [ "$a" = "$PROJECT_REF" ] || { echo "Aborted."; exit 1; }
  read -r -p "Type BACKUP DONE to confirm you have a backup: " a; [ "$a" = "BACKUP DONE" ] || { echo "Aborted."; exit 1; }
fi

for m in "${MIGS[@]}"; do
  printf '%-70s' "applying $m ..."
  if sql_file "supabase/migrations/$m.sql"; then
    sql_text "insert into supabase_migrations.schema_migrations(version, name) values ('${m%%_*}', '${m#*_}') on conflict do nothing" >/dev/null
    echo ok
  else
    echo "FAILED"; echo; echo "Stopped. This file ran as one transaction, so it changed nothing. Files before it are applied."
    echo "Tell Claude which file failed and paste the message above."; exit 1
  fi
done
for m in "${SUPERSEDED[@]}"; do
  sql_text "insert into supabase_migrations.schema_migrations(version, name) values ('${m%%_*}', '${m#*_}') on conflict do nothing" >/dev/null
done
echo; echo "Verification:"; 
if [ "$TARGET" = local ]; then
  DOCKER_HOST="unix://$HOME/.colima/default/docker.sock" docker exec -i -e PGPASSWORD=pp-local-only pp-db psql -h 127.0.0.1 -U supabase_admin -d postgres -tA -F' | ' < supabase/release/verify.sql
else
  supabase db query --linked -f supabase/release/verify.sql -o table
fi
echo; echo "Done. Next: deploy the frontend, create your first SUPER_ADMIN, set the email templates (supabase/release/README.md)."
