#!/bin/sh
# Disposable Postgres + PostgREST carrying the live database's structure (no live data).
set -e
cd "$(dirname "$0")/../.."
SCHEMA="${1:?usage: db-up.sh <prod-schema.sql>}"
docker rm -f pp-test-rest pp-test-db >/dev/null 2>&1 || true
docker network create pp-test >/dev/null 2>&1 || true
docker run -d --name pp-test-db --network pp-test -e POSTGRES_PASSWORD=local postgres:16-alpine >/dev/null
until docker exec pp-test-db pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; do sleep 1; done
sql() { docker exec -i pp-test-db psql -q -X -U postgres -d postgres "$@"; }
sql -v ON_ERROR_STOP=1 < e2e/local/bootstrap.sql
( echo "set check_function_bodies = off; set search_path = public, extensions;"; cat "$SCHEMA" ) | sql 2>&1 | grep -E "ERROR" || true
for m in supabase/migrations/2026121500000[9]_*.sql supabase/migrations/202612150000[1-9][0-9]_*.sql; do sql -v ON_ERROR_STOP=1 < "$m"; done
docker run -d --name pp-test-rest --network pp-test -p 127.0.0.1:54322:3000 \
  -e PGRST_DB_URI=postgres://authenticator:local@pp-test-db:5432/postgres -e PGRST_DB_SCHEMAS=public -e PGRST_DB_EXTRA_SEARCH_PATH=public,extensions \
  -e PGRST_DB_ANON_ROLE=anon -e PGRST_JWT_SECRET=local-test-only-secret-at-least-32-characters postgrest/postgrest:v12.2.12 >/dev/null
sleep 3
curl -s -o /dev/null -w "postgrest %{http_code}\n" http://127.0.0.1:54322/
