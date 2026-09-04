# F — Ledger Backfill: Code Review + Expected Reconciliation Report

`run_ledger_backfill_v1()` (`supabase/migrations/20260904001000_phase2_backfill_ledger.sql`)
reviewed as a production financial migration. **Not executed** (no DB / no prod
data). Findings + the exact output the next engineer must produce when it runs.

## Review checklist

| Property | Result | Notes |
|---|---|---|
| Deterministic reference generation | ✅ | `idempotency_key = 'backfill:v1:' || user_id`; `reference` identical. No timestamp, no random. |
| Deterministic ordering | ✅ | Single `for r in (select … group by user_id)` — order does not affect the result (one txn per user, independent). |
| Rerun safety | ✅ | `post_ledger_transaction` returns the existing txn on `idempotency_key` hit → no second credit. `ledger_backfill_review` uses `on conflict (user_id) do update` → row refreshed, not duplicated. |
| No double counting | ✅ | `attributed` is a single `sum(delta) filter (…)` over the legacy ledger; each legacy row counted once. |
| Opening-balance strategy | ✅ (conservative) | Credits **only** `attributed` (system-attributable rows). `quarantined = legacy_total − attributed` is recorded but **not** credited — must be adjudicated by a human. This is deliberately safe against the P0-1 mint. |
| System/migration account | ✅ | Counter-leg is the singleton `admin_adjustment` account. Every backfill txn balances (debit `admin_adjustment`, credit `user_available`). |
| Legacy anomaly handling — negative `attributed` | ⚠️ **gap** | `if r.attributed > 0` skips users whose attributed sum is ≤ 0. A user who legitimately spent more than they earned in the legacy system (net negative) is given **0**, not a negative opening balance. For beta this is acceptable (no one is owed money); document it. If any such user exists, the `ledger_backfill_review` row shows `attributed < 0` and must be reviewed. |
| Legacy anomaly — `legacy_total` positive but `attributed` 0 | ✅ handled | Row created with `quarantined = legacy_total`; nothing credited; `unreviewed_quarantines` > 0 blocks `pp_redemption_enabled` via `v_backfill_reconciliation`. |
| Integer precision | ✅ | `delta` is `int`; `sum()` → `bigint`; `amount_minor` is `bigint`. No float. |
| Null handling | ✅ | `coalesce(sum(...), 0)`. |
| Duplicate reference across the ledger | n/a | Legacy `pulsepoints_ledger` has no unique on `(user_id, ref_type, ref_id)` before Phase 1; the backfill aggregates so duplicates just sum. If duplicates represent a legacy double-credit bug, they inflate `attributed` — the reconciliation total (below) will not match an independent hand count, which is the signal to investigate. |
| Impossible histories (row with `delta` but no `reason`/`ref`) | falls to `quarantined` | Predicate requires a known `ref_type` or a known `reason` prefix; anything else is quarantined. |
| Auth | ✅ | `is_platform_super_admin(auth.uid())` required; `grant execute … to service_role` (run via a trusted job, not a client). |

### Action items before running

1. Add a branch for `attributed < 0`: record it, credit 0, **flag `reviewed=false`** so it shows up in `unreviewed_quarantines`. (One-line change; do it in the same PR that runs the backfill so it's testable against real data.)
2. Decide policy for net-negative legacy users (write-off vs carried negative) — `decision-log.md`.

## Expected reconciliation report (produced by K2 when this runs)

The run must output, and a human must sign:

```
BACKFILL v1 — <staging project> — <date> — run by <name>

run_ledger_backfill_v1() returned:
  users_seen        : <N>
  users_credited    : <M>          (M <= N; users with attributed > 0)
  value_credited    : <V> PP       (Σ attributed over credited users)
  value_quarantined : <Q> PP       (Σ (legacy_total − attributed), all users)

v_backfill_reconciliation:
  legacy_total            : <L>    -- raw sum(delta) over pulsepoints_ledger
  attributed_total        : <A>    -- Σ ledger_backfill_review.attributed
  quarantined_total       : <QT>   -- Σ ledger_backfill_review.quarantined
  user_available_total    : <U>    -- Σ ledger_account_balances where kind='user_available'
  unreviewed_quarantines  : <UQ>

PASS iff:
  (1) L == A + QT                        exact
  (2) U == A                             exact  (no post-backfill activity yet)
  (3) every ledger_transactions row nets to 0   (Σdebit = Σcredit)
  (4) no ledger_account_balances.balance_minor < 0
  (5) UQ == 0 before pp_redemption_enabled is ever set true
      (each quarantine row set reviewed=true with a reviewer_id + note)

Discrepancies (list every user_id where hand-audit != attributed):
  <none | table>

Anomalies carried forward (net-negative legacy users, disputed rows):
  <none | table with decision reference>

Sign-off:  eng ____________   finance/ops ____________   date __________
```

Store the completed report at `docs/production-readiness/reconciliation/backfill-v1-<date>.md`.
