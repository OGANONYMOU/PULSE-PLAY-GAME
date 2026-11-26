# Live-schema audit harness

Re-runs the baseline audit against a **local** replica of the production schema. Production is only ever read
(catalog queries). Needs Docker (Colima works), the Supabase CLI logged in and linked, Python 3 and Node.

1. `mkdir -p supabase/audit/.work` then `python3 supabase/audit/fetch.py` (read-only: catalogs -> `.work/schema.json`) and
   `python3 supabase/audit/gen.py` (-> `.work/baseline.sql`).
2. Start a Supabase Postgres image as container `pp-db` (password `pp-local-only`), the GoTrue and PostgREST images on a
   Docker network `pp-net`, and `node supabase/audit/proxy.mjs` (port 54321). Put keys in `.work/keys.json`
   (`anon`, `service_role` HS256 JWTs for your local JWT secret). Create the five `*@test.local` users through the Auth API.
3. `supabase/audit/reset.sh <migration files...>` rebuilds the baseline and applies the migrations.
4. `python3 supabase/audit/probe.py <name>` (19 attacks, expect 0 exploitable), `python3 supabase/audit/positive.py`
   (19 legitimate flows), `APP=http://localhost:4175 node supabase/audit/roles.mjs` and `live.mjs` (Chromium, per role).

The local stack has no Storage or Realtime service, so storage policies are checked by reading them, not by uploading.
