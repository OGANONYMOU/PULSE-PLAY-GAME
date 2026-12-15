#!/bin/sh
# Fresh database, then the journeys. Needs stack.mjs and the dist-local preview running.
set -e
cd "$(dirname "$0")/../.."
e2e/local/db-up.sh "$1"
docker exec -i pp-test-db psql -q -X -v ON_ERROR_STOP=1 -U postgres -d postgres < e2e/local/seed.sql
docker exec -i pp-test-db psql -q -X -v ON_ERROR_STOP=1 -U postgres -d postgres < e2e/local/bracket-check.sql >/dev/null
sleep 1
npx playwright test -c e2e/local/playwright.config.ts flows.spec.ts --output=test-results-local/out
