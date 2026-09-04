# K6 — Monitoring & Alerting (B10, B11)

## Sentry (B10)
```bash
npm i @sentry/react
# Vercel env: VITE_SENTRY_DSN=<dsn>  VITE_APP_ENV=staging  VITE_APP_RELEASE=$(git rev-parse --short HEAD)
# build with hidden source maps + upload:
#   vite build   (vite.config: build.sourcemap = 'hidden')
#   npx @sentry/cli sourcemaps upload --release "$VITE_APP_RELEASE" dist/assets
```
Test:
1. In staging, `import { log } from '@/lib/log'; log.error('K6 sentry test', { probe: 1 })` from a throwaway button.
2. **PASS:** the event appears in Sentry within 60s, tagged `environment=staging`, `release=<sha>`, and the payload contains **no** `Authorization` header / token / `sk_` string (scrubbed by `beforeSend`).

## Operational alerts (B11)
```bash
# enable extensions (Supabase dashboard → Database → Extensions): pg_cron, pg_net
psql "$STAGING_DB_URL" <<SQL
select public.set_ops_config('alert_webhook_url', '<slack-or-pagerduty-incoming-webhook>');
select public.set_ops_config('functions_base_url', 'https://<ref>.functions.supabase.co');
select public.set_ops_config('cron_bearer', '<random>');
-- schedule block from 20260904000700 (re-run if pg_cron was enabled after that migration)
SQL
```
Tests:
1. **Job failure alert:** `select public.run_job('k6_probe', 'select 1/0');`
   → `job_runs` row `ok=false`; **PASS:** a message reaches the alert webhook within seconds via `notify_ops`.
2. **Invariant alert:** temporarily create a negative balance in a transaction you roll back is not possible (immutable) — instead run `select public.job_invariant_checks()` after deliberately… *do not*. Instead assert the wiring: `select public.notify_ops('warning','K6 invariant probe', '{"probe":true}'::jsonb);` → **PASS:** received.
3. **Webhook-rejection burst:** send 10 bad-signature webhooks (K3-6) → **PASS:** the `count in (10,...)` branch of `record_webhook_rejection` fires `notify_ops`.
4. **Cron running:** wait 10 min → `select job_name, ok, finished_at from job_runs order by started_at desc limit 10;` shows recent successful rows for `lock_due_tournaments`, `open_settlement_window`, `invariant_checks`, `reconcile_payments`.

## PASS criteria
- Sentry receives a scrubbed test error.
- A forced job failure pages a human (webhook received).
- Scheduled jobs are executing (recent `job_runs` rows, `ok=true`).
- `blockers.json` B10, B11 → `verified`.
