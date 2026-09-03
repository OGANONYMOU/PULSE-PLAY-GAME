# PulsePlay — Final Production Hardening & Real-Money Launch Readiness

**Pass date:** 2026-09-04 · **Branch:** `main` · **Base:** `af321fe` · **New commits:** `98ffe41 … d8bf8e9` (14)
**Environment available to this pass:** repo + Node/Vite build + `supabase` CLI **without Docker** (no local Postgres, no `pg_dump`/`psql`), **no** Supabase staging/prod access, **no** Paystack account, **no** KYC vendor, **no** Sentry DSN, **no** DNS control.

Consequence, stated up front: **every database migration, ledger reconciliation, Paystack flow and payout flow in this system is `IMPLEMENTED`, not `VERIFIED`.** Nothing in the money path has been executed against a real Postgres or a real payment provider in this pass. That is the dominant fact in the verdict below.

---

## 1. Executive verdict

### `NO-GO` for real money.  Interim state: `BETA ONLY` (play-money) once the Phase 0–1 migrations are applied.

Why not GO:
- **DB reproducibility is `FAILED`.** Static analysis proves `supabase db reset` cannot build the schema from zero — 18 core tables (`profiles`, `tournaments`, `pulsepoints_ledger`, `matches`, `tournament_participants`, `leaderboard_entries`, `audit_logs`, `outbox_events`, …) are created by **none** of the dated migrations; they live only in the 14 un-ordered root `supabase_*.sql` scripts. The first dated migration `ALTER`s `profiles` and would error on a blank DB. The fix (a generated `00000000000001_baseline_schema.sql` from a prod `pg_dump`) **requires DB access this pass did not have**.
- **No migration has been applied anywhere.** 13 new migrations, 0 executed.
- **The ledger backfill has never run.** `run_ledger_backfill_v1()` is authored + fixture-designed; it has not touched real data, so the legacy→double-entry economic total is unproven.
- **Paystack is not integrated.** No account, no secret key, no webhook registered. The 5 Edge Functions compile; none has processed a real or sandbox event.
- **The payout provider path is new and unexercised.** `paystack-payout-transfer` / `paystack-payout-status` were added this pass; no transfer has ever been initiated.
- **KYC has no data source.** `kyc_status` cannot be self-asserted (good), but nothing populates it, so redemption is unreachable — correct fail-closed behaviour, not a working feature.
- **Compliance sign-off does not exist** (external, mandatory).

Why BETA-ONLY is reachable soon: with `real_money_enabled=false` (the seeded default) and paid tournaments disabled, the app is a functioning play-money product. Getting there needs only: apply `20260904000000` + `20260904000100` + `20260904000200` to production (additive, guarded), confirm the kill-switch flags, and keep paid creation off.

---

## 2. Readiness score

Scored as **evidence-weighted**: authored-but-unrun code earns partial credit; nothing earns "verified" credit without execution evidence.

| Layer | Prev (authored) | Now | Basis |
|---|--:|--:|---|
| Payments / Wallet / Economy | 60 | **42** | Full model + 5 Edge Functions + purchase/payout/settlement RPCs authored **and hardened this pass** (fixed a NULL-swallow idempotency bug, an unauthenticated `settle_tournament`, the flat/double-entry escrow disconnect). But **zero executed**; Paystack absent. Down-weighted because the earlier 60 over-credited unrun code. |
| Security | 72 | **70** | RLS lockdown solid; this pass found + fixed a **P0 world-readable secret table**, an **auth hole on settle_tournament**, and an **organizer free-seat path**. Not verified against a live DB; a few residual items (webhook DoS surface, `paystack-verify` now gated). |
| Compliance readiness | — | **10** | `kyc_status` state machine + guards + provider-webhook boundary exist. No vendor, no legal sign-off, no age-capture UI. Entirely external. |
| Backend (RPC / functions) | 70 | **66** | Coherent; `search_path` pinned everywhere; internal RPCs `service_role`-only; but unrun, and the Phase 7 guards are only wired into join/withdraw so far (settlement/payout guard-wiring pending the consolidated migration). |
| Database / migrations | 70 | **35** | **`db reset` FAILED** (see §1). 13 well-formed migrations that **cannot currently be applied from zero**. Strategy + generator script exist; execution blocked. |
| Data integrity / ledger | — | **58** | Double-entry model, immutability triggers, deferred balance constraint, pre-validation in `post_ledger_transaction`, idempotency, once-per-ref uniques, backfill logic — all authored and covered by pgTAP **that has not run**. |
| Auth | 82 | **80** | Password-reset page + recovery flow, resend-verification, `isEmailVerified`, `RequireVerifiedEmail` on `/wallet` + `/tournaments/create`, `require_verified_email()` in paid join — all build-green. Email-confirm must still be enabled in Supabase Auth settings; role-boundary DB tests unrun. |
| Fraud / abuse | 45 | **48** | `rate_limit_check` wired into `join_tournament`; velocity/daily caps in `request_payout`; identity = `auth.uid()` (not client-supplied). Webhook flood surface noted, not mitigated. Unrun. |
| Testing / QA | 45 | **40** | 6 pgTAP suites (join, settlement, roles, ledger, backfill-design, adversarial regressions) + e2e containment specs. **None executed** — no Docker. The number is for *authored coverage of the right things*, discounted hard for zero execution. |
| Observability / SRE | 68 | **62** | `notify_ops()` webhook wiring added so invariant/job failures reach a human; `ops_config` (admin-only) replaces the secret-in-`platform_settings` bug. Sentry still dormant (no DSN). No alert has actually fired. |
| DevOps / deployment | 75 | **72** | CI pipeline authored (its DB job needs Docker to pass); migration/deploy/rollback runbooks; `build-baseline-migration.sh`. The CI DB job has never gone green because the chain doesn't reset. |
| Frontend | 85 | **85** | Auth flows added, `as any` removed from money call sites via `src/lib/rpc.ts`. Unchanged elsewhere. |
| SEO | 70 | **70** | `robots.txt` / `sitemap.xml` present; canonical domain still an open business decision (D9). |

### Overall: **~52 / 100** (evidence-weighted).

The previous "~68 as authored code" was optimistic: it counted unrun migrations and untested Edge Functions near-complete. Applying the prompt's own scoring standard (">85 requires strong integration-test evidence; >90 requires a staging full money lifecycle"; unrun = partial credit), and factoring the newly-confirmed `db reset` failure, ~52 is the honest number. The *architecture* is largely right; the *verification* is almost entirely outstanding.

---

## 3. Work completed in this pass

| # | Issue | Implementation | Files | Tests | Result | Commit |
|---|---|---|---|---|---|---|
| 12.1 | `post_ledger_transaction` swallowed a `(kind,reference)` unique collision as an idempotency race and returned `NULL`, letting `settle_tournament` proceed as if a txn had posted | Pre-validate legs (≥2, positive, balanced) → raise `P0001` before insert; on `unique_violation`, return the winner **only if** the idempotency key now exists, else re-`raise` | `20260904000300` | `adversarial_test.sql` #1–2 | `IMPLEMENTED` (unrun) | `ea3680e` |
| 12.2 | `settle_tournament` granted to `authenticated` with **no caller check** — any user could trigger prize payouts | Require `is_platform_admin` OR tournament `created_by`/`organizer_id` OR `tournament_staff` role in (`host`,`manager`) | `20260904000600` | `adversarial_test.sql` #3 | `IMPLEMENTED` | `ea3680e` |
| 12.3 | `settle_tournament` swept an absent prize place's share to `platform_revenue`; also would sweep the whole pool if nobody finished | Two-pass: allocate only across places with a real finisher, re-normalised by present bps; refuse settlement when zero eligible finishers (→ refund) | `20260904000600` | `settlement_test.sql` | `IMPLEMENTED` | `ea3680e` |
| 12.4 | With `use_double_entry` ON, `join_tournament`/`withdraw` still wrote the **flat** `pulsepoints_ledger` and never funded `tournament_escrow` → settlement always found empty escrow | New migration redefines both to branch on the flag: post `entry_fee_debit`/`entry_fee_refund` (`user_available`↔`tournament_escrow`) via `post_ledger_transaction`; folds in `rate_limit_check` + `require_verified_email` for paid joins; blocks organizer self-entry into own paid event | `20260904000900` | `adversarial_test.sql` #4; `join_tournament_test.sql` | `IMPLEMENTED` | `ea3680e` |
| 12.5 | Legacy→double-entry backfill existed only as prose | `run_ledger_backfill_v1()` (SUPER_ADMIN/service): credits **only** system-attributable value, quarantines the rest in `ledger_backfill_review`; `v_backfill_reconciliation` view; one `admin_adjustment` opening txn per user keyed `backfill:v1:<uid>`, rerunnable | `20260904001000` | `backfill_test.sql` (design), runbook | `IMPLEMENTED`; production run `BLOCKED — ENVIRONMENT` | `ea3680e` |
| 12.6 | `platform_settings` was `USING (true)` (world-readable) and the reconcile job wanted a service key stored in it — **P0 key exposure** | Restrict `platform_settings` reads to 4 non-sensitive keys; add admin-only `ops_config` for infra/alert config + a low-privilege `cron_bearer`; secrets proper stay in Edge Function secrets only | `20260904001100` | `adversarial_test.sql` #6 | `IMPLEMENTED` | `cf17f8e` |
| 12.7 | Invariant-breach `job_runs` rows were unread ("alert nobody watches") | `notify_ops(severity,title,body)` → `pg_net` POST to a configurable webhook; `run_job()` calls it on any job failure | `20260904001100` | — | `IMPLEMENTED` (needs `pg_net` + webhook URL) | `cf17f8e` |
| 12.8 | Payout state machine had **no code that calls Paystack** | `paystack-payout-transfer` (recipient → `mark_payout_processing` → `/transfer`, does **not** auto-fail after initiation) and `paystack-payout-status` (`/transfer/verify` → `complete_payout`\|`fail_payout`, idempotent); both internal-auth only | `supabase/functions/paystack-payout-transfer/`, `paystack-payout-status/` | — | `IMPLEMENTED`, unexercised | `cf17f8e` |
| 12.9 | Organizer could `INSERT` participants into their **own paid** tournament free via `tp_staff_write` (FOR ALL) | Split into `tp_staff_modify` (UPDATE), `tp_staff_delete`, `tp_staff_insert_free_only` (INSERT allowed only when `entry_fee = 0`) | `20260904001200` | `adversarial_test.sql` #5 | `IMPLEMENTED` | `d8bf8e9` |
| 12.10 | `paystack-verify` was unauthenticated | Requires service key or `cron_bearer` | `supabase/functions/paystack-verify/` | — | `IMPLEMENTED` | `d8bf8e9` |
| 12.11 | Auth: no password reset / verification UX | `ResetPassword` page (`/auth/reset`, request + recovery modes); `AuthContext.resetPassword/updatePassword/resendVerification/isEmailVerified`; `RequireVerifiedEmail` guard on `/wallet` + `/tournaments/create`; "Forgot password?" on SignIn | `src/pages/ResetPassword.tsx`, `src/components/auth/RequireVerifiedEmail.tsx`, `src/contexts/AuthContext.tsx`, `src/pages/SignIn.tsx`, `src/App.tsx` | `kill-switch.spec.ts` (existing); manual | `VERIFIED` (build + typecheck green; behaviour needs a real Supabase Auth project to fully exercise) | `ea3680e` |
| 12.12 | `as any` on money call sites | `src/lib/rpc.ts` typed boundary (`joinTournament`, `withdrawFromTournament`, `purchaseInit`, `requestPayout`); swapped join + purchase call sites | `src/lib/rpc.ts`, `Tournaments.tsx`, `TournamentDetail.tsx`, `Wallet.tsx` | build | `VERIFIED` (lint `as any` count 130→127, build green) | `ea3680e` |
| 12.13 | `db reset` reproducibility unknown | Static analysis script proved 18 core tables uncreated by any migration; `scripts/build-baseline-migration.sh` to generate the baseline from a prod dump; recorded in `00-baseline-audit.md` | `scripts/build-baseline-migration.sh`, audit doc | — | Finding `VERIFIED` (`FAILED`); fix `BLOCKED — ENVIRONMENT` | `cf17f8e` |

Build, typecheck, lint: **green** after every commit (`npm run build`, `npm run typecheck`, `eslint` 0 errors / 127 warnings — all pre-existing `set-state-in-effect` / sanctioned `as any` in non-financial code).

---

## 4. Migration evidence

**What ran:** nothing. No `supabase db push`, no `supabase db reset`, no `apply_migration`. No DB was reachable.

**What exists** (`supabase/migrations/`, 13 files, all `AUTHORED — NOT APPLIED`):

```
20260904000000_platform_kill_switch.sql
20260904000100_phase1_lock_financial_tables.sql
20260904000200_phase1_join_tournament_rpc.sql
20260904000300_phase2_accounts_ledger.sql
20260904000400_phase3_payments.sql
20260904000450_phase4_payout_rpcs.sql
20260904000600_phase5_settlement.sql
20260904000700_phase8_scheduled_jobs.sql
20260904000800_phase7_auth_abuse.sql
20260904000900_phase5_join_withdraw_double_entry.sql
20260904001000_phase2_backfill_ledger.sql
20260904001100_phase12_secret_config_and_alerts.sql
20260904001200_phase12_tighten_participant_and_verify.sql
```

**Reproducibility check (static, `VERIFIED`):** a Python pass over `supabase/migrations/*.sql` finds 46 tables/views created and **18 required tables created by nothing**: `profiles, games, tournaments, tournament_participants, matches, pulsepoints_ledger, tournament_wallet_transactions, leaderboard_entries, outbox_events, audit_logs, posts, announcements, clubs, organizers, organizer_members, global_permissions, tournament_rounds, match_confirmations`. → **`supabase db reset` FAILS today.**

**Required next action:** run `scripts/build-baseline-migration.sh` with a read-only prod connection to emit `00000000000001_baseline_schema.sql`; review; double-`supabase db reset` + `supabase test db` on a scratch project; commit. Then apply the chain to staging.

---

## 5. Ledger reconciliation evidence

**Status: `BLOCKED — ENVIRONMENT`.** No production data.

Authored and fixture-ready:
- `run_ledger_backfill_v1()` — for each profile, `legacy_total = sum(delta)`, `attributed = sum(delta) filter (<system-attributable predicate>)`, `quarantined = legacy_total − attributed`. Credits `user_available` with **`attributed` only** (never the raw sum — the pre-Phase-1 open INSERT policy means raw sums may include minted PP). Quarantine rows land in `ledger_backfill_review` for human adjudication.
- `v_backfill_reconciliation` view asserts: `legacy_total = attributed_total + quarantined_total`; `user_available_total = attributed_total` (pre-activity); `unreviewed_quarantines = 0` is a gate for `pp_redemption_enabled`.
- Idempotent: keyed `backfill:v1:<uid>`; rerun credits nothing extra.
- Procedure: `docs/runbooks/ledger-reconciliation.md`.

No totals/counts can be reported — the function has not executed against real rows.

---

## 6. Payment (purchase) verification evidence

**Status: `IMPLEMENTED`, `NOT VERIFIED`.** No Paystack account; functions never invoked.

Design review of the three functions:

| Scenario | Design behaviour | Reviewed |
|---|---|---|
| Normal | `paystack-purchase-init` (user JWT) → `create_pending_purchase` (server computes PP from `platform_settings.purchase`, posts `purchase_pending`) → Paystack `/transaction/initialize` → browser redirect → webhook `charge.success` → `paystack-verify` (amount+status+currency against Paystack API) → `complete_purchase` (`user_pending`→`user_available`) | ✅ code path exists |
| Replay (same webhook N×) | `payment_events` unique on `provider_event_id`; duplicate insert → `{ok:true, duplicate}` and returns; `complete_purchase` idempotent on `purchase_completed:<ref>` | ✅ |
| Webhook + manual verify concurrently | `complete_purchase` locks the `payments` row `FOR UPDATE`, early-returns if already `completed` | ✅ |
| Out-of-order (verify before webhook) | `paystack-verify` grants nothing; only `complete_purchase` (via webhook, after verify) moves value | ✅ |
| Tampering (amount / user / pp / reference in the browser) | `create_pending_purchase` ignores client PP; `paystack-verify` compares `data.amount === payments.amount_kobo` and currency; mismatch → `ok:false` → no credit | ✅ (logic present) |
| Invalid signature | `verifyPaystackSignature` (HMAC-SHA512, constant-time) → recorded with `signature_valid=false`, returns 401, **no action** | ✅ |
| Valid signature, unknown reference | recorded; `complete_purchase` raises `unknown reference`; event left unprocessed for reconcile | ✅ |
| Failed / abandoned | `charge.failed` → `fail_purchase` (reverses the `purchase_pending` hold); never credits | ✅ |
| Provider timeout on init | `paystack-purchase-init` catches, calls `fail_purchase`, returns 502 — recoverable | ✅ |
| Currency mismatch | `paystack-verify` requires `currency==='NGN'` | ✅ |

**Residual concerns:** (a) webhook records **every** invalid-signature POST → unbounded `payment_events` growth if flooded (needs an edge rate-limit / cap); (b) if `paystack-verify` is not deployed, `charge.success` silently never completes (fails closed, but a silent stuck state).

---

## 7. Payout verification evidence

**DB state machine:** `IMPLEMENTED`. **Actual provider transfer:** `IMPLEMENTED` this pass (`paystack-payout-transfer`), **never executed**.

| Aspect | State |
|---|---|
| `request_payout` (reserve `user_available`→`user_pending`, KYC gate, `min_pp`, daily PP cap, daily request-count cap, row lock) | `IMPLEMENTED`, unrun |
| `approve_payout` (admin only) | `IMPLEMENTED`, unrun |
| `paystack-payout-transfer` (recipient create → `mark_payout_processing` `user_pending`→`payout_pending` → `/transfer`; does **not** mark complete on HTTP-200; internal-auth only) | `IMPLEMENTED`, unrun |
| `paystack-webhook` `transfer.success`/`failed`/`reversed` → `complete_payout` / `fail_payout` | `IMPLEMENTED`, unrun |
| `paystack-payout-status` reconcile (`/transfer/verify` → terminal) | `IMPLEMENTED`, unrun |
| Retry safety after "provider accepted, we timed out" | Design: transfer stays `processing`; `mark_payout_processing` idempotent; reconcile resolves. **Not exercised.** |
| Lost success webhook | Design: `paystack-payout-status` recovers via `/transfer/verify`. **Not exercised.** |
| Failed transfer returns funds exactly once | `withdrawal_failed` keyed `payout_failed:<id>`; `fail_payout` requires `state='processing'`. **Not exercised.** |
| Insufficient platform Paystack balance | Not handled explicitly — `/transfer` would error; payout would sit `processing`; reconcile shows failed. **Gap: no pre-check / no operator alert wired specifically for this.** |

**Verdict for this section: not launch-ready.** A payout system with zero real or sandbox transfers cannot be signed off.

---

## 8. Security verification

Adversarial static review of the final schema (STEP 12 + 22). `VERIFIED` = reasoned from the committed SQL; **no live-DB pen test was possible**.

**Closed / cannot find a path (given migrations applied):**
- Mint PulsePoints — `pulsepoints_ledger`/`ledger_*`/`pulsepoints_balances`/`tournament_wallet_transactions` INSERT/UPDATE/DELETE revoked from `anon,authenticated`; no permissive policy; append-only triggers; `post_ledger_transaction` `service_role`-only + pre-validated.
- Double-spend / double-charge / double-refund / double-prize / double-payout — idempotency keys + once-per-`(kind,reference)` uniques + state checks under `FOR UPDATE`.
- Join without paying — `tournament_participants` INSERT now staff/admin **and free-tournament only**; paid seating only via `join_tournament`.
- Join a full tournament — tournament row `FOR UPDATE` + active-count check.
- Settle twice / change prize amounts — `financial_state` guard + reference unique; payout math is `escrow × bps`, `prize_amount` is not read at settlement.
- Refund + prize both — withdrawers aren't in `leaderboard_entries`; `settled` can't transition to `refund_pending`.
- Moderator → admin — `is_platform_admin` excludes MODERATOR; routes + RPCs use it; DB `is_admin_or_moderator` only backs moderation tables.
- Bypass feature flags — every money RPC checks `platform_flag`; `settle_tournament` needs `real_money_enabled` **and** `use_double_entry`.
- Self-assert KYC — `kyc_status` writes revoked; no policy.
- Call privileged RPCs directly — internal RPCs `revoke all from public` + `grant … to service_role`; user-facing money RPCs check authz in-body.
- Replay signed provider events — `payment_events` unique + idempotent RPCs.
- Unbalanced ledger transaction — `post_ledger_transaction` pre-check + deferred constraint trigger.
- `SECURITY DEFINER` `search_path` — pinned (`pg_catalog, public, pg_temp`) on all; `platform_flag` uses `''`. `revoke create on schema public from anon, authenticated`.

**Fixed this pass:** world-readable secret in `platform_settings` (P0); unauthenticated `settle_tournament` (P0); unauthenticated `paystack-verify` (P2); organizer free-seat into own paid event (P1); NULL-swallow in `post_ledger_transaction` (P1).

**Open security items:**
- **P1** — `db reset` failure means the *actual* deployed policy set can't be reproduced/audited as a unit; a live RLS audit against staging is still required.
- **P2** — webhook endpoint has no flood protection (invalid-signature rows accrue).
- **P2** — `tp_staff_modify` still lets an organizer flip a paid participant's `status` (e.g. to `winner`) directly; settlement reads `leaderboard_entries` not `tournament_participants.status`, so this doesn't move money, but it's a data-integrity latitude worth a follow-up (route result entry through an RPC with evidence).
- **P2** — no automated test that low-privilege roles are refused on **every** financial table/RPC (the pgTAP covers the important ones, not exhaustively; and none has run).

---

## 9. Test evidence

**Commands run this pass:**
```
npm run build      → ✓ (tsc -b + vite build) after every commit
npm run typecheck  → ✓ (exit 0)
npm run lint       → ✓ 0 errors, 127 warnings (pre-existing)
supabase test db   → NOT RUN — requires Docker (absent). 6 pgTAP suites authored.
npm run test:e2e   → NOT RUN — requires a dev server + seeded Supabase project.
```

**pgTAP suites present (`supabase/tests/`, unexecuted):**
- `rls_financial_test.sql` — P0-1..P0-4, P0-9: no client mint / balance write / txn fabrication / self-seat; `join_tournament` works + idempotent.
- `join_tournament_test.sql` — capacity, full, double-join, paid kill-switch, insufficient balance, `client_request_id` idempotency (one participant row).
- `settlement_test.sql` — 630/270 split of a 1000 pool at 10% fee, escrow drained, replay no-op.
- `role_boundaries_test.sql` — `is_platform_admin` excludes MODERATOR; MODERATOR can't `set_platform_flag`.
- `ledger_invariants_test.sql` — I1 balanced, I2 positive, I5 idempotent, I11 immutable.
- `adversarial_test.sql` — Phase 12 regressions (unbalanced rejected clearly; `(kind,reference)` collision raises not NULL; non-admin can't settle; organizer can't self-enter paid; direct paid-participant INSERT denied; `platform_settings` doesn't leak).

**CI (`.github/workflows/ci.yml`):** authored; the `database` job (reset-from-zero + determinism + pgTAP + type drift) **has never passed** because the chain doesn't reset. `frontend`, `security` (gitleaks + `npm audit`) jobs are runnable.

---

## 10. Operational verification

| Item | State |
|---|---|
| Kill switch | `IMPLEMENTED` — `platform_flags` + `platform_flag()`/`set_platform_flag()`; client `killSwitch.ts` fails closed. Not exercised against a DB. |
| Monitoring (Sentry) | `IMPLEMENTED`, **dormant** — `monitoring.ts` no-ops without `VITE_SENTRY_DSN`; `@sentry/react` not installed. No error has been captured. `BLOCKED — EXTERNAL`. |
| Invariant alerts reach a human | `IMPLEMENTED` this pass — `notify_ops()` → `pg_net` webhook; `run_job()` calls it on failure. **Needs `pg_net` enabled + `ops_config.alert_webhook_url` set.** Never fired. |
| Cron jobs | `IMPLEMENTED` — 5 jobs + `run_job()` advisory-locked wrapper + `job_runs`. Not scheduled anywhere; `pg_cron` not enabled. |
| Runbooks | `IMPLEMENTED` — 10 runbooks. **None exercised** (`BLOCKED — ENVIRONMENT`). |
| Deployment procedure | `IMPLEMENTED` — `docs/database/migration-strategy.md` §7 + this doc §13. Never performed. |
| Rollback / recovery | `IMPLEMENTED` (documented per surface; ledger corrections = compensating entries). Never performed. |

---

## 11. Remaining blockers

| ID | Sev | Int/Ext | Blocker | Exact action | Launch impact |
|---|---|---|---|---|---|
| B1 | **P0** | Internal (needs DB) | `supabase db reset` fails — 18 core tables uncreated by any migration | Run `scripts/build-baseline-migration.sh` against a read-only prod URL → review → double-reset + `supabase test db` on a scratch project → commit `00000000000001_baseline_schema.sql` | Blocks CI, blocks any clean environment, blocks real confidence in the deployed schema |
| B2 | **P0** | Internal (needs staging DB) | No migration applied or verified anywhere | Apply the 13 (+baseline) migrations to a staging project in order; run pgTAP; run the invariant suite | Nothing below can be verified until this happens |
| B3 | **P0** | Internal (needs prod data) | Ledger backfill never run; legacy economic total unproven | Execute `run_ledger_backfill_v1()` in staging against a prod restore; reconcile via `v_backfill_reconciliation`; adjudicate every `ledger_backfill_review` quarantine; two-person sign-off | Can't trust any opening balance; can't flip `use_double_entry` |
| B4 | **P0** | External | No Paystack account / secret key / registered webhook | Provision live Paystack, business verification, enable transfers; set `PAYSTACK_SECRET_KEY` as an Edge Function secret; register the webhook URL | No purchases, no payouts |
| B5 | **P0** | External | No KYC vendor; `kyc_status` has no data source | Select + integrate a vendor into the `kyc_status` webhook boundary; build the age-capture UI | Redemption cannot open |
| B6 | **P0** | External | No compliance/legal sign-off (NG gaming law, payments, NDPR, 18+, AML/KYC, tax) | Legal review; record reviewer + date in `decision-log.md` | Real money is unlawful without it |
| B7 | **P1** | Internal | Phase 7 guards wired only into join/withdraw | Add `rate_limit_check` + `require_verified_email` to `request_payout`, `fund_tournament`, create-tournament, dispute-create (in the consolidated migration) | Abuse surface on the other money endpoints |
| B8 | **P1** | Internal | Payout provider path (`paystack-payout-transfer`) never exercised, even in sandbox | Paystack test mode: full request→approve→transfer→webhook→reconcile, incl. timeout + lost-webhook + failed-transfer | Payouts unproven |
| B9 | **P1** | Internal | Purchase path never exercised, even in sandbox | Paystack test mode: normal + replay + out-of-order + tamper + bad-signature + failed | Purchases unproven |
| B10 | **P1** | External | Sentry not provisioned | Create project; `npm i @sentry/react`; set `VITE_SENTRY_DSN`; wire source-map upload; trigger a test error | No production error visibility |
| B11 | **P1** | Internal | `pg_cron` + `pg_net` not enabled; jobs unscheduled; no alert webhook | Enable extensions; run the schedule block; set `ops_config.alert_webhook_url` + `functions_base_url` + `cron_bearer`; verify a forced failure pages someone | No automated integrity enforcement / alerting |
| B12 | **P1** | Internal | e2e suite is thin; nothing runs in CI DB job | Stand up a seeded test Supabase project; write the `auth/tournament-join/wallet/admin-rbac/settlement` specs (`e2e/README.md`); make the CI `database` job green | Regressions will ship silently |
| B13 | **P2** | Internal | Webhook records unbounded invalid-signature rows | Add an edge rate-limit / IP cap; retention/TTL on `payment_events` | DoS / storage bloat |
| B14 | **P2** | Internal | `tp_staff_modify` lets an organizer set a paid participant's `status` directly | Route result/placement entry through an RPC that requires evidence; restrict the status column | Data-integrity latitude (no direct money impact) |
| B15 | **P2** | Internal | `as any` still on some admin financial tooling + `useWallet`/payout call sites | Regenerate `src/types/database.ts` after B2; extend `src/lib/rpc.ts`; add the CI type-drift gate (already authored) | Type-safety on money code |
| B16 | **P2** | External | Canonical domain undecided (`.app` vs `.gg`) | Business decision → update `index.html` og:url, `sitemap.xml`, `robots.txt`, `VITE_SITE_URL` together | SEO / correctness only |

---

## 12. External configuration still required

Pure environment/vendor/legal actions — no code will complete these:

1. **Supabase** — a staging project + a prod restore into it; enable extensions `pg_cron`, `pg_net`; a read-only prod connection string for the baseline generator.
2. **Paystack** — live account + business verification; transfers/payouts enabled; `PAYSTACK_SECRET_KEY` (live) and a test key; webhook URL registered; `APP_ORIGIN` set.
3. **KYC vendor** — contract + integration into the `kyc_status` webhook boundary.
4. **Sentry** (or equivalent) — project + DSN + auth token for source-map upload.
5. **Compliance/legal** — written sign-off on NG gaming/competition law, payments & consumer protection, NDPR, 18+ restrictions, AML/KYC, tax. Recorded in `decision-log.md`.
6. **Supabase Auth settings** — turn on "Confirm email"; review Auth rate-limit defaults.
7. **DNS / domain** — pick the canonical domain; point it; confirm no staging indexing.
8. **Ops** — an alert webhook (Slack/PagerDuty) URL for `ops_config.alert_webhook_url`; an on-call rotation.
9. **Open product decisions** — `decision-log.md` D2, D6, D13, D15 (+ D9 domain).

---

## 13. Launch activation checklist (ordered)

**Stage A — make it reproducible (internal)**
1. Generate + commit `00000000000001_baseline_schema.sql` (B1).
2. On a scratch project: `supabase db reset --no-seed` ×2 → empty diff; `supabase test db` all green; `supabase gen types typescript --local > src/types/database.ts` (commit if changed). CI `database` job green.

**Stage B — staging apply + reconcile (internal)**
3. Restore a prod snapshot into staging. `pg_dump` backup recorded.
4. `supabase db push` the full chain to staging. Capture: migration versions, RLS state, function `search_path`s, grants, indexes, triggers, cron jobs.
5. Run `run_ledger_backfill_v1()`; check `v_backfill_reconciliation` (`legacy = attributed + quarantined`; `user_available_total = attributed_total`); adjudicate all quarantines to zero; two-person sign-off (B3).
6. Run the financial invariant suite (§ invariants). Zero violations.

**Stage C — provider wiring in test mode (internal + external)**
7. Deploy Edge Functions to staging with **Paystack test** keys (B4). Register the test webhook.
8. Enable `pg_cron` + `pg_net`; run the schedule block; set `ops_config`; force a job failure → confirm the alert reaches a human (B11).
9. `npm i @sentry/react`; set staging DSN; trigger a test error → confirm capture (B10).

**Stage D — controlled money lifecycle in staging (internal)**
10. Flip `real_money_enabled`, `use_double_entry`, `pp_purchase_enabled` for **an internal test account only** (a per-account allowlist flag, not global).
11. Purchase (test card) → webhook → verify → `user_available` credit. Reconcile the chain by reference.
12. Enable `paid_registration_enabled`; internal test account joins a paid tournament → `entry_fee_debit` → escrow.
13. Run the tournament to completion → `settle_tournament` → winner `user_available`. Prove `prizes + fee + remainder = escrow`.
14. Enable `pp_redemption_enabled`; `request_payout` → `approve_payout` → `paystack-payout-transfer` (test) → `transfer.success` webhook → `withdrawal_completed`. Reconcile.
15. Adversarial re-run in staging: replay each webhook; double-submit each RPC; out-of-order; bad signature; timeout. No extra value moves.

**Stage E — production (internal + external), money OFF**
16. Legal sign-off recorded (B6). KYC live (B5). Paystack **live** keys.
17. Prod backup. Deploy freeze. `supabase db push` to prod (additive/guarded; the baseline is a near-no-op there). Deploy Edge Functions. Deploy frontend.
18. Post-deploy: `platform_flags` all money-OFF; `ledger_accounts` singletons present; 0 definer functions without `search_path`; invariant job green; Sentry receiving.

**Stage F — staged production activation (internal)**
19. Enable `pp_purchase_enabled` for an internal prod account; one **real low-value** purchase; reconcile.
20. Broaden `pp_purchase_enabled`. Watch dashboards 24–48h.
21. Enable `paid_registration_enabled`; run one controlled real paid tournament; settle; reconcile.
22. Enable `pp_redemption_enabled` for an internal account; one real low-value payout; reconcile.
23. Broaden redemption last, with per-account KYC gating and manual approval retained until volume justifies an auto-approve threshold (D15).

Every stage keeps `set_platform_flag('real_money_enabled', false)` one statement away (`docs/runbooks/emergency-economy-shutdown.md`).

---

## 14. Final CTO sign-off

**Would I authorize PulsePlay to accept real customer money today? No.**

The security and financial *architecture* is now, in my assessment, structurally sound: a locked-down double-entry ledger, atomic idempotent money RPCs, server-enforced kill switches, a real settlement/refund/payout model, and — after this pass — no privilege-escalation or money-mint path I can find by reading the schema. The Phase 12 review found and fixed five real defects (a P0 secret exposure, a P0 missing authz on settlement, a P1 escrow disconnect, a P1 free-seat path, a P1 idempotency NULL-swallow) that a launch without this review would have shipped.

But *nothing in the money path has been executed.* No migration has been applied. `supabase db reset` is proven broken. The legacy balance has never been reconciled. Paystack does not exist in this system yet. No payout has ever been sent. There is no compliance sign-off. Per the standard the task itself sets — ">85 requires strong integration-test evidence; a GO requires no unresolved P0" — this is a clear **NO-GO**, and honestly still short of "TECHNICALLY READY — EXTERNAL BLOCKERS REMAIN" because the biggest remaining blockers (B1–B3, B8–B9, B11–B12) are *internal* and *unstarted for lack of a database*, not external.

**Recommended posture:** ship as **play-money BETA** now (apply `20260904000000/000100/000200`, keep every money flag off, keep paid-tournament creation disabled), and work B1→B3→B7→B11→B12 internally in parallel with B4/B5/B6 externally. Re-review for real-money GO only after Stage D (the full controlled lifecycle in staging) passes with reconciliation evidence.
