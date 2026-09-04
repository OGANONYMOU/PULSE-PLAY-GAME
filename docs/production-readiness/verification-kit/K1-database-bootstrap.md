# K1 — Database Bootstrap (B1, B2)

Goal: `supabase db reset` reproduces the full schema from zero, deterministically,
and the pgTAP suite passes. **Do this on a scratch project only.**

## Prereqs
- Docker running; `supabase` CLI ≥ 2.x.
- Either the candidate baseline (`supabase/migrations/20260101000000_legacy_schema_baseline.sql`,
  regenerate with `npm run db:baseline`) OR the prod-dump baseline from A3.

## Procedure

```bash
supabase start
npm run db:analyze                       # must print "0 error(s)"

# 1st reset — expect failures on the first run; this is the repair loop.
supabase db reset --no-seed 2>&1 | tee /tmp/reset1.log
```

**Repair loop:** for each failure in `/tmp/reset1.log`:
- object-already-exists → add `if not exists` / `or replace` / a `do $$ … exception when duplicate_object`.
- object-does-not-exist → the source that creates it is ordered too late; fix the
  `ORDER` array in `scripts/assemble-candidate-baseline.sh` and `npm run db:baseline`,
  OR the prod-dump baseline is missing it (re-dump per A3).
- policy/constraint conflict → the legacy scripts define it twice; keep one
  (the newest intent), delete the earlier from the baseline.
Re-run `supabase db reset --no-seed` until it exits 0.

```bash
# Determinism
supabase db reset --no-seed
supabase db diff --schema public > /tmp/diff.txt
test ! -s /tmp/diff.txt && echo "DETERMINISTIC" || { cat /tmp/diff.txt; echo "FAIL"; }

# pgTAP
supabase test db 2>&1 | tee /tmp/pgtap.log

# generated types
supabase gen types typescript --local > src/types/database.ts
git diff --stat src/types/database.ts
```

## PASS criteria (all required)
1. `supabase db reset --no-seed` exits **0**.
2. A second reset + `supabase db diff --schema public` → **0 bytes**.
3. `supabase test db`: **every** file, **0** failing assertions. Suites that
   must be green: `rls_financial_test`, `ledger_invariants_test`,
   `join_tournament_test`, `settlement_test`, `role_boundaries_test`,
   `adversarial_test`, `operating_mode_test`.
4. `src/types/database.ts` regenerated and committed.
5. `npm run db:analyze` → 0 errors.
6. `npm run readiness:beta` → **PASS** (B1/B2 flip to `verified` in blockers.json).

## On success
- Replace the candidate baseline with the A3 prod-dump baseline if not already done.
- `git rm -r supabase/_baseline scripts/assemble-candidate-baseline.sh` once the
  dump-derived baseline is committed.
- Update `blockers.json`: B1, B2 → `verified` with the reset log SHA.
- Apply to a real **staging** project: `supabase link` + `supabase db push`;
  capture `supabase migration list`.
