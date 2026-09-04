# A3 — Baseline Input Contract

The repo-derived candidate baseline
(`supabase/migrations/20260101000000_legacy_schema_baseline.sql`) is
**unverified** and contains one fully-reconstructed table (`public.profiles`).
Before real-money work, replace it with a baseline derived from the actual
production schema. This document is the executable handoff — no prose
interpretation required.

## What is needed

A **schema-only** dump of the production database's `public` schema (plus a
short allow-list of `storage`/`auth` objects the app depends on), with **zero
rows**, **no owners**, **no grants to real roles**, sanitized of anything
secret, transformed into an idempotent first migration.

## Prerequisites (operator machine)

- `psql` + `pg_dump` **≥ 15** (match the prod major version; Supabase is 15).
- A **read-only** Postgres connection string to production **or** to a staging
  DB that was restored from a recent prod backup. Get it from Supabase →
  Project Settings → Database → Connection string (use the **read-only** pooler
  user if one exists; otherwise a role with only `USAGE`/`SELECT`).
  `export PROD_DB_URL='postgresql://…'`
- `supabase` CLI + Docker, and a **scratch** Supabase project (local `supabase
  start`, or a throwaway cloud project) for validation.

## Step 1 — capture

```bash
pg_dump "$PROD_DB_URL" \
  --schema-only --no-owner --no-privileges --no-comments \
  --schema=public \
  --exclude-table='public.schema_migrations' \
  --exclude-table='public._prisma_migrations' \
  -f prod_public_schema.sql

# storage bucket rows the app relies on (data, but not secret):
psql "$PROD_DB_URL" -Atc \
  "select 'insert into storage.buckets (id,name,public) values ('||quote_literal(id)||','||quote_literal(name)||','||public||') on conflict (id) do nothing;'
   from storage.buckets where id in ('avatars','banners','clips','match-proofs');" \
  > storage_buckets.sql
```

Do **not** dump `auth.*` or `storage.objects` data. The app's own
`storage.objects` **policies** are already in the legacy scripts / dated
migrations; keep those, not a dump of them.

## Step 2 — sanitize (mandatory)

```bash
# Fail if anything secret-shaped slipped in.
grep -nEi \
  'sk_live_|sk_test_|service_role|SUPABASE_SERVICE|PAYSTACK_SECRET|BEGIN (RSA|EC|OPENSSH) PRIVATE KEY|xox[baprs]-|-----BEGIN|password[[:space:]]*=|secret[[:space:]]*=' \
  prod_public_schema.sql && { echo "SECRET-SHAPED CONTENT — stop, review"; exit 1; } || echo "secret scan clean"

# Fail if any row data leaked (schema-only should have none).
grep -nE '^(INSERT INTO|COPY) ' prod_public_schema.sql && { echo "ROW DATA present — re-dump --schema-only"; exit 1; } || echo "no row data"

# PII columns are fine to have as DDL; ensure no default contains a real value.
grep -nEi "DEFAULT '.*@.*\..*'" prod_public_schema.sql || true   # eyeball any hits
```

## Step 3 — transform into the migration

```bash
{
  cat <<'HDR'
-- 00000000000001_baseline_schema.sql  (GENERATED from prod pg_dump — do not hand-edit)
-- Source: production public schema, schema-only, sanitized. See
-- docs/production-readiness/verification-kit/A3-baseline-input-contract.md
-- On production this is a near-no-op (guarded). On a blank DB it is the foundation.
HDR
  sed -E \
    -e 's/^CREATE TABLE /CREATE TABLE IF NOT EXISTS /' \
    -e 's/^CREATE SEQUENCE /CREATE SEQUENCE IF NOT EXISTS /' \
    -e 's/^CREATE INDEX /CREATE INDEX IF NOT EXISTS /' \
    -e 's/^CREATE UNIQUE INDEX /CREATE UNIQUE INDEX IF NOT EXISTS /' \
    -e 's/^CREATE (OR REPLACE )?VIEW /CREATE OR REPLACE VIEW /' \
    -e 's/^CREATE TYPE /-- (type, guard manually) CREATE TYPE /' \
    prod_public_schema.sql
  echo
  cat storage_buckets.sql
} > supabase/migrations/00000000000001_baseline_schema.sql

# CREATE TYPE has no IF NOT EXISTS — wrap each in a DO/EXCEPTION block by hand
# (grep for the commented markers above).
```

## Step 4 — remove the candidate, validate

```bash
git rm supabase/migrations/20260101000000_legacy_schema_baseline.sql
git rm -r supabase/_baseline

supabase db reset --no-seed        # fix any failure in 00000000000001_*, repeat
supabase db reset --no-seed        # MUST be clean
supabase db diff --schema public   # MUST be empty (determinism)
supabase test db                   # pgTAP green
supabase gen types typescript --local > src/types/database.ts
git add -A && git commit
```

## PASS criteria (numeric)

- `supabase db reset --no-seed` exits 0 **twice in a row**.
- `supabase db diff --schema public` output is **0 bytes** after the second reset.
- `supabase test db`: **all** pgTAP files pass, **0** failures.
- `git diff --stat src/types/database.ts` after `gen types`: committed (drift resolved).
- Secret scan in Step 2: **0** hits.
- `scripts/analyze-migrations.mjs`: **0** errors.
