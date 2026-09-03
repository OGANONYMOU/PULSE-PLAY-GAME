# Monitoring & Alerting

Nothing here exists in the codebase yet beyond `src/lib/log.ts` +
`src/lib/monitoring.ts` (Sentry bootstrap, no-op until `VITE_SENTRY_DSN` is
set). This document is the target state and the wiring checklist.

## 1. Error monitoring (Sentry or equivalent)

- `npm i @sentry/react`, provision a project, set `VITE_SENTRY_DSN`,
  `VITE_APP_ENV`, `VITE_APP_RELEASE` (git SHA) in Vercel.
- Upload source maps in the build step; do **not** deploy public source maps
  (`sentry-cli sourcemaps upload` + `vite build` with `sourcemap: 'hidden'`).
- Edge Functions: wrap each handler; capture on any non-2xx with the
  `reference` / `tournament_id` as tags.

## 2. Metrics to watch

| Metric | Source | Alert |
|---|---|---|
| `payment_events` with `signature_valid = false` (last 1h) | DB | **page** on ≥ 1 |
| `payment_events` unprocessed > 15 min | DB (`processed_at is null`) | warn ≥ 1, page ≥ 5 |
| `payments` stuck `pending` > 1h | DB | warn |
| `payout_requests` in `processing` > 6h | DB | page |
| any `ledger_account_balances` where `kind='user_available'` and `balance_minor < 0` | DB invariant job | **page** immediately |
| Σ `tournament_escrow` balances vs Σ outstanding obligations mismatch | DB invariant job | **page** |
| auth failures / 401 rate spike | Sentry / edge logs | warn |
| `join_tournament` error rate | Sentry | warn > 5% |
| scheduled job failure (any) | `job_runs` table | page |
| Vercel deploy failed | Vercel | notify |
| Paystack API 5xx rate | edge logs | warn |

## 3. `job_runs` table (added by Phase 8 migration)

Every scheduled job writes a row: `job_name, started_at, finished_at, ok,
counts jsonb, error`. Alert on `ok = false` or `finished_at is null` after 2×
the job's expected duration.

## 4. Post-deploy checks (run after every prod `db push`)

```sql
select key, enabled from public.platform_flags order by key;          -- expect real_money_* = false until launch
select count(*) from public.ledger_accounts where kind = 'external_clearing';  -- expect 1
select proname, prosecdef,
       (select option_value from pg_options_to_table(proconfig) where option_name='search_path') as sp
from pg_proc where pronamespace = 'public'::regnamespace and prosecdef and proconfig is null;  -- expect 0 rows
```

## 5. Dashboards

- **Money**: purchases/day, PP in circulation (Σ `user_available`), escrow total,
  payouts/day, platform_fee balance, failed transfers.
- **Tournaments**: created, funded, settled, cancelled, avg time-to-settle,
  disputes open.
- **Trust**: bans, moderation queue depth, signature failures, admin actions
  (`audit_logs`).
