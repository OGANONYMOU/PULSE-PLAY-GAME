# Database Migration Strategy

**Problem (from the baseline audit §6):** the schema is spread across **14 root
`supabase_*.sql` files** applied by hand plus **12 dated `supabase/migrations/`
files**, of which 4 are drift-fixes. There is no known-good way to reproduce the
production schema from zero, and several tables/policies are defined more than
once with conflicting shapes.

**Goal:** one ordered, reproducible migration history that a clean environment
can apply top-to-bottom, without invalidating the dated migrations already
applied to production.

---

## 1. What is authoritative today

The **production database** is authoritative for current *state*. The dated
`supabase/migrations/*.sql` files (`20260117…` → `20260711…`) are assumed
applied. The Phase 0–2 files added by this program
(`20260904000000` … `20260904000300`) are the first migrations authored under
the new discipline and are **not yet applied**.

The 14 root `supabase_*.sql` files are **historical bootstrap scripts**. Some of
their content is in production (per the README's manual "run these in order"
flow); some is superseded by later dated migrations. They are **not** a
migration history and must stop being edited.

---

## 2. Target layout

```
supabase/
  config.toml
  migrations/                 # the ONLY source of truth. Ordered, immutable once merged.
    20260117000001_*.sql       # existing dated migrations — unchanged
    ...
    20260711000006_*.sql
    20260904000000_platform_kill_switch.sql
    20260904000100_phase1_lock_financial_tables.sql
    20260904000200_phase1_join_tournament_rpc.sql
    20260904000300_phase2_accounts_ledger.sql
    20260904000500_baseline_reconcile.sql   # see §3 — makes a fresh DB match prod
    ...                                       # all further Phase 3-11 migrations
  tests/                       # pgTAP — run by `supabase test db`
    ledger_invariants_test.sql
    rls_financial_test.sql
    join_tournament_test.sql
    role_boundaries_test.sql
  seed.sql                     # non-PII dev seed data
_archive/sql/                  # the 14 root supabase_*.sql, moved verbatim, read-only
```

---

## 3. The `20260904000500_baseline_reconcile.sql` migration

A fresh database applying only the dated migrations will be **missing**
everything that lives only in the root scripts (e.g. `pulsepoints_ledger`,
`tournament_wallet_transactions`, `tournament_engine` RPCs, `organizers`,
`br_*`, community tables). Phase 0–2 migrations assume those exist.

`20260904000500_baseline_reconcile.sql` is a single, idempotent migration that
brings a fresh DB up to the *pre-Phase-0 production shape*, built by:

1. Taking a schema-only dump of production:
   `pg_dump --schema-only --no-owner --no-privileges $PROD_URL > /tmp/prod_schema.sql`
2. Diffing it against a fresh DB that has only the dated migrations applied:
   `supabase db reset` on a scratch project, then
   `migra "postgresql://scratch" "postgresql://prod_schema_loaded" > diff.sql`
   (or `supabase db diff --linked` if the project is linked).
3. Hand-reviewing `diff.sql` — resolving the known drift explicitly:
   - `pulsepoints_balances`: keep the **view** (ledger sum); drop the table (Phase 1 already deprecates it, Phase 6 drops it).
   - `audit_log` vs `audit_logs`: standardise on `audit_logs`; migrate rows; drop `audit_log`.
   - `tournament_participants.status` check: settle on `('joined','checked_in','dropped','withdrawn')`.
   - conflicting `tournaments` INSERT policies: keep exactly one (organizer-or-admin), drop the rest.
4. Committing the reviewed diff as the migration, wrapped so every statement is
   `IF NOT EXISTS` / `OR REPLACE` / guarded — safe on both a fresh DB and prod
   (on prod it is a near-no-op that only reconciles drift).
5. `supabase migration repair` / marking it applied on production after a
   dry-run in staging.

After this migration exists, **`supabase db reset` reproduces production.**

---

## 4. Rules going forward

1. **Never edit a migration that has been merged to `main`.** Fix-forward with a new one.
2. **One concern per migration.** Name: `<UTCyyyymmddHHMMSS>_<verb>_<subject>.sql`.
3. **Idempotent where practical** — `create ... if not exists`, `drop ... if exists`, `create or replace`. Data migrations guard on their own completion.
4. **RLS + grants in the same migration as the table.** A `create table` PR that doesn't also `enable row level security` and add policies fails review.
5. **Every `SECURITY DEFINER` function** sets `search_path` and `revoke`s from `public` before granting to the intended role.
6. **No new root `supabase_*.sql`.** They are archived and read-only.
7. **CI gate (below) must pass** — a clean `supabase db reset` + `supabase test db` + type generation with no diff.

---

## 5. Generated types

`src/types/database.ts` / `src/lib/database.types.ts` must be regenerated after
every schema change:

```
supabase gen types typescript --local > src/types/database.ts
```

CI fails if the committed file differs from a fresh generation. Phase 11
replaces the financial-path `as any` casts with these types first.

---

## 6. Local workflow

```bash
supabase start                     # needs Docker
supabase db reset                  # applies every migration + seed.sql from zero
supabase test db                   # pgTAP suite in supabase/tests/
supabase gen types typescript --local > src/types/database.ts
npm run build && npm run lint
```

`supabase db reset` twice in a row must produce byte-identical `supabase db diff`
output (empty) — that is the determinism check CI enforces.

---

## 7. Applying to production (per release)

1. Merge migrations to `main` (CI green).
2. On a **staging** project linked to a prod schema snapshot: `supabase db push`, smoke-test.
3. Backup prod (`pg_dump`), record the restore command in the release ticket.
4. `supabase db push --linked` to prod during a low-traffic window.
5. Verify `platform_flags` state, run the post-deploy checks in
   `docs/operations/monitoring.md` §"post-deploy".
6. Roll back = restore from step 3's backup (schema changes here are additive /
   guarded, so most roll back cleanly; destructive ones — the Phase 6
   `pulsepoints_balances` table drop — get their own backup + window).
