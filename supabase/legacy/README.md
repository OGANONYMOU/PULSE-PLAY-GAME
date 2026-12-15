# Legacy SQL — historical, do not run

These files are the schema as it grew before PulsePlay had a single source of truth.
They overlap and contradict each other (for example `pulsepoints_balances` is a view in
one file and a table in another, and `notifications` exists in two shapes), so they
**cannot be replayed in order** to rebuild the database.

They are kept only for reference and for the security regression suite
(`npm run test:db`), which loads them best-effort and patches the gaps.

The source of truth going forward is `supabase/migrations/`. A clean baseline
(`supabase db dump --schema public`) should replace this folder — see `docs/SECURITY.md`.
