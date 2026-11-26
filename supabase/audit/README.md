# Live-schema audit harness

Re-runs the audit against a **local** replica of the production schema. Production is only ever read (catalog queries).
Needs Docker (Colima works), the Supabase CLI logged in and linked, Python 3 and Node.

## One-time setup
1. `mkdir -p supabase/audit/.work`, then `python3 supabase/audit/fetch.py` (read-only: catalogs -> `.work/schema.json`)
   and `python3 supabase/audit/gen.py` (-> `.work/baseline.sql`).
2. Containers on a Docker network `pp-net`: `pp-db` (Supabase Postgres, password `pp-local-only`), `pp-auth` (GoTrue, with the
   templates in `templates/` served over HTTP and SMTP pointed at `pp-mail`), `pp-rest` (PostgREST), `pp-storage`
   (storage-api), `pp-mail` (Mailpit). Then `node supabase/audit/proxy.mjs` (one gateway on port 54321).
   Put HS256 JWTs for your local secret in `.work/keys.json` (`anon`, `service_role`). Create the five `*@test.local`
   users through the Auth API and run `reset.sh` once.

## Each run
`supabase/audit/reset.sh <migration files...>` rebuilds production's baseline and applies the given migrations
(or use `TARGET=local supabase/release/apply.sh` to test the real release script).

| Script | What it proves |
|---|---|
| `probe.py` | 19 attacks through the real API (expect 0 exploitable) |
| `rpc_sweep.py` | signed-in users calling tournament-management functions on someone else's tournament |
| `positive.py` | 21 legitimate flows still work (join, withdraw, profile, staff moderation, XP) |
| `features.py` | the new tables and functions: permissions, room-code privacy, BR scoring, auto-expire (31 checks) |
| `concurrency.py` | parallel joins, withdrawals and XP claims cannot double-charge, oversell or exceed caps |
| `storage_tests.py` | real file uploads: folder scoping, private proofs, signed URLs (20 checks) |
| `roles.mjs`, `mobile.mjs` | every route as every role in Chromium, desktop and phone width |
| `live.mjs`, `admin_ui.mjs` | real UI money path; admin ban/unban and moderator limits |
| `email_flows.mjs` | register, confirm, forgot/reset password with real emails, links opened in another browser |

The local stack has no Realtime service, so live-update subscriptions are not exercised.
