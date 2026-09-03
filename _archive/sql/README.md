# Archived SQL (historical — do not run)

These scripts predate the migration discipline in
`docs/database/migration-strategy.md`. They are kept for provenance only.

- **Do not edit them.**
- **Do not run them** against any database. The authoritative schema is
  `supabase/migrations/*.sql`.
- New environments are built with `supabase db reset`, which applies the dated
  migrations plus `..._baseline_reconcile.sql` (see the migration strategy doc).

The 14 root `supabase_*.sql` files in the repo root are on the same path to
being moved here once `..._baseline_reconcile.sql` has captured everything they
contributed to production and CI proves a clean reset reproduces prod.

Currently archived:
- `supabase_tournament_reset_audit_phase_a.sql`
- `supabase_tournament_reset_audit_phase_a2.sql`
