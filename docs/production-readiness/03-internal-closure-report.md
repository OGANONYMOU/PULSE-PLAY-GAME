# PulsePlay — Internal Blocker Closure + Safe Beta Release Candidate

**Pass date:** 2026-09-04 · **Branch:** `main` · **Base:** `0eab00b`
**Commits:** `4735ff3`, `4bfcadf`, `a75ad56`, `4397b8f`, + Pass-2 `<this commit>`
**Environment:** repo + Node/Vite build + `supabase` CLI **without Docker/Postgres**; no Supabase staging/prod, no Paystack, no KYC, no Sentry, no DNS. No external verification was performed or claimed.

---

## Pass-2 addendum (2026-09-04, continued)

Re-audited the Pass-1 fixes and closed the remaining **internal** items:

| Blocker | Was | Now | What landed (this commit) |
|---|---|---|---|
| **B7** — abuse guards only in join/withdraw | P1 open | **implemented_unverified** | `20260904001600`: `rate_limit_check` + `require_verified_email` faithfully re-woven into `request_payout` and `fund_tournament`; `rate_limit_check` into `settle_tournament`; a `BEFORE INSERT` trigger rate-limits direct `disputes` creation. Regression: `supabase/tests/abuse_guards_test.sql`. |
| **B14** — organizer can flip participant status | P2 open | **implemented_unverified** | `20260904001600`: `trg_tp_block_reinstate` rejects a staff/organizer direct UPDATE that moves a participant *out of* `withdrawn`/`dropped` (re-joining must use `join_tournament`, which sets a txn-local authorisation flag); admins may override. Also confirmed the live `status` CHECK is `('joined','checked_in','dropped','withdrawn')` — `'winner'` was never settable. |
| **B15** — `as any` on money paths | P2 open | **implemented_unverified (partial)** | `src/lib/rpc.ts` `walletSnapshot()` typed boundary; `useWallet.ts` no longer casts. Residual: `AdminLoyalty` + `AdminTournamentControl` still cast (non-ledger admin tooling; needs regenerated types = B2). |
| **Analyzer** | — | hardened | `scripts/analyze-migrations.mjs` now also detects **intra-file FK ordering** — a `CREATE TABLE` whose FK target is created *later in the same file*. Run against the assembled candidate baseline: **0 violations** → the inferred concatenation order in `assemble-candidate-baseline.sh` is FK-consistent for every table the baseline defines. (Still `IMPLEMENTED — UNVERIFIED` until a real `db reset`.) |

**Repository-controlled blocker status after Pass 2:** every P0 is `environment` or `external` (B1–B6, B17). Every remaining `internal`-type blocker (B7, B14, B15) is now `implemented_unverified` with a regression test authored — **zero repository-controlled blockers are `open`.** The one P0 that is repo-*adjacent*, B1, cannot be fully closed here: `public.profiles` has no definition anywhere in the repository (it was created via the Supabase dashboard), so a byte-correct baseline is impossible without a production schema dump. The reconstruction + the exact dump contract (`verification-kit/A3`) are the maximum the repo can provide.

Build / typecheck / lint green; `analyze-migrations.mjs` 0 errors after all Pass-2 changes.

---

## 1. Executive verdict — three independent release states

| State | Value | Why |
|---|---|---|
| **Code readiness** | **READY** | Build / typecheck / lint green. `scripts/analyze-migrations.mjs`: **0 errors**. Static attack-surface re-audit (PART J) finds **no mint / double-move path** in the committed schema. Every repository-controllable defect is either fixed or reduced to "needs a database to *verify*". The candidate baseline is assembled and the analyzer is clean; the only remaining code step (validate + repair it on a scratch DB) is *execution*, not design. |
| **Play-money beta deployment readiness** | **DEPLOYMENT VERIFICATION REQUIRED** | `supabase db reset` has **never** successfully built the schema (B1: 38 tables + `profiles` live only in un-ordered legacy scripts). No migration has been applied anywhere (B2). Per the corrected standard in the brief, a beta is not deployable until one real Supabase environment accepts the migration chain and the non-money smoke tests pass. `npm run readiness:beta` → **FAIL (B1, B2)** — correct. |
| **Real-money launch readiness** | **NOT VERIFIED** | Nothing in the money path has executed against Postgres or a payment provider. 13 blockers gate real money (B1–B12, B17). `npm run readiness:real-money` → **FAIL** — correct. |

---

## 2. Previous blocker status (B1–B16 + B17)

| ID | Old status | New status | What changed this pass | Remaining requirement |
|---|---|---|---|---|
| **B1** db reset can't reproduce schema | P0 open | **implemented_unverified** | Full object inventory (`verification-kit/A1`). `supabase/_baseline/00_profiles_reconstructed.sql` (profiles has NO repo definition). `scripts/assemble-candidate-baseline.sh` → `20260101000000_legacy_schema_baseline.sql` (CANDIDATE). Exact prod-dump contract (`A3`). `scripts/analyze-migrations.mjs` in CI. | Run `verification-kit/K1` on a Docker host: repair loop until `db reset` is clean + deterministic; then replace the candidate with the A3 dump-derived baseline. |
| **B2** no migration applied | P0 open | open | — | Apply the chain to a staging Supabase project (K1 tail). |
| **B3** ledger backfill never run | P0 impl_unverified | implemented_unverified | Line-by-line review (`verification-kit/F`); fixed the net-negative-`attributed` case to stay flagged for review across reruns; documented the exact reconciliation report. | Run `verification-kit/K2` against a prod restore; adjudicate all quarantines; two-person sign-off. |
| **B4** no Paystack account | P0 external | external_dependency | — | Provision live Paystack + secret + webhook. |
| **B5** no KYC vendor | P0 external | external_dependency | — | Integrate a vendor into the `kyc_status` webhook boundary; build age-capture UI. |
| **B6** no compliance sign-off | P0 external | external_dependency | — | Legal review; record in `decision-log.md`. |
| **B7** Phase-7 guards only in join/withdraw | P1 impl_unverified | implemented_unverified | `rate_limit_check` + `require_verified_email` are now wired into `join_tournament` (`20260904000900`). | Wire into `request_payout`, `fund_tournament`, `settle_tournament`, dispute-create (consolidated migration) + pgTAP. |
| **B8** payout provider path unexercised | P1 impl_unverified | implemented_unverified | Added `paystack-payout-transfer` + `paystack-payout-status`; `payout_transition_ok()` + `trg_payout_state_guard` + frozen amount/link columns (`20260904001400`). | Run `verification-kit/K4` in Paystack test mode. |
| **B9** purchase path unexercised | P1 impl_unverified | implemented_unverified | — (code reviewed in `verification-kit/GIJ`). | Run `verification-kit/K3`. |
| **B10** Sentry not provisioned | P1 external | external_dependency | — | `verification-kit/K6`. |
| **B11** cron/pg_net not enabled; no alert route | P1 impl_unverified | implemented_unverified | `notify_ops()` webhook wiring; `run_job()` alerts on failure; `ops_config` (admin-only) replaces the secret-in-`platform_settings` bug. | Enable extensions; set `ops_config`; force a failure and confirm a human is paged (K6). |
| **B12** e2e thin; CI db job never green | P1 impl_unverified | implemented_unverified | CI split into Tier 1 (always) / Tier 2 (needs Postgres); Tier 2 reports **SKIPPED**, never PASS, when unavailable. 3 new pgTAP suites (`operating_mode`, expanded `adversarial`). | Stand up a test project; write the auth/join/wallet/rbac/settlement specs; make Tier 2 execute. |
| **B13** webhook invalid-sig unbounded | P2 open | **implemented_unverified** | `20260904001500` + `paystack-webhook` rewrite: forged requests hit a bounded daily aggregate (`webhook_rejections`) with burst alerts; no per-request row. | Load test in staging (K3-6). |
| **B14** organizer can set participant status | P2 open | open (accepted for beta) | — | Route result entry through an evidence-gated RPC; column trigger. **No money impact** (settlement reads `leaderboard_entries`). |
| **B15** `as any` on some money paths | P2 open | open | `src/lib/rpc.ts` typed boundary added; join + purchase call sites migrated. | After B2: `supabase gen types`; migrate `useWallet` + admin; enable the CI type-drift gate. |
| **B16** canonical domain undecided | P2 external | external_dependency | — | Business decision → update the 4 files. |
| **B17** Supabase Auth "Confirm email" unknown | P1 (new) | open | Identified during the PART-D auth review: `signUp()` does not require confirmation, yet `RequireVerifiedEmail` + `require_verified_email()` assume `email_confirmed_at`. | Enable "Confirm email" in the project's Auth settings; review Auth rate-limits. **Blocks beta.** |

---

## 3. Repository-controlled blockers closed / advanced in this pass

| Item | Commit | Result |
|---|---|---|
| Migration static analyzer (`analyze-migrations.mjs`) + CI Tier-1 job | `4735ff3` | new — 0 errors on the current set; catches ref-before-create, dup timestamps, definer-without-search_path, money-table write grants, destructive ops |
| Object inventory + reconstructed `profiles` + candidate baseline + prod-dump contract | `4735ff3` | B1 open → implemented_unverified |
| Operating mode (`operating_mode_real_money`, default PLAY_MONEY) — third independent gate on every money key; `require_real_money_mode()`; `trg_tournaments_block_paid` | `4735ff3` | accidental real-money activation now requires flipping **three** server flags |
| `npm run readiness:{check,beta,real-money}` + `blockers.json` manifest + schema | `4735ff3` | machine-checkable gates; beta FAILs on B1/B2, real-money FAILs on 13 |
| CI split Tier 1 / Tier 2; skipped Postgres jobs report SKIPPED not PASS | `4735ff3` | no more false-green |
| Play-money UI coherence: `BetaModeNotice`, Wallet hides Redeem + cash framing, tournament-create disables fee/prize fields + forces 0 | `4bfcadf` | play-money mode no longer implies cash economics |
| Auth hardening: robust recovery-link detection, expired-link handling, "refresh after verify" | `4bfcadf` | PART D |
| `operating_mode_test.sql` (double gate, `require_real_money_mode`, paid-tournament block, defect-3 accounting equation) | `4bfcadf` | PART E |
| Payout state machine: `payout_transition_ok()` + guard trigger + frozen columns | `a75ad56` | PART H — illegal jumps rejected at the DB |
| Webhook invalid-sig bound (`webhook_rejections` + `record_webhook_rejection` + burst alerts) | `a75ad56` | B13 → implemented_unverified |
| `join_tournament` cross-tournament concurrent-debit race — `FOR UPDATE` on the user's `profiles` row in the paid branch | `a75ad56` | PART I — real race, fixed |
| `notify_ops()` + `run_job()` alert-on-failure + `ops_config` (secret-config moved out of world-readable table) | `a75ad56` / earlier `cf17f8e` | B11 advanced |
| Backfill net-negative-`attributed` handling | `a75ad56` | PART F |

---

## 4. Baseline migration result

**A repository-derived baseline is only *partially* possible; a production schema dump is still strictly required.**

Evidence: `public.profiles` — the single most foundational table — is created by **no SQL file anywhere in the repo** (every file only `ALTER`s it). It was created via the Supabase dashboard quickstart. `supabase/_baseline/00_profiles_reconstructed.sql` reconstructs it from `src/types/database.ts` + every `ADD COLUMN` statement, but its exact column types / constraints / defaults are **unverified**. Additionally the 12 legacy root scripts contain overlapping / historically-superseded policy definitions whose net effect a clean reset may surface as conflicts.

What was produced: `supabase/migrations/20260101000000_legacy_schema_baseline.sql` — reconstructed `profiles` + the 12 root scripts concatenated in inferred dependency order (`scripts/assemble-candidate-baseline.sh`). It is labelled **CANDIDATE — IMPLEMENTED, NOT EXECUTED** and CI asserts that header stays. It gives `supabase db reset` a starting point for the K1 repair loop; it is **not** trustworthy as-is.

Authoritative path: `verification-kit/A3-baseline-input-contract.md` — exact `pg_dump --schema-only` command, namespace list, secret/PII sanitisation, the idempotency transform, and numeric PASS criteria. Replace the candidate with the dump-derived `00000000000001_baseline_schema.sql` and delete `supabase/_baseline/` + the assembler.

---

## 5. Play-money safety proof — real money disabled at four independent layers

| Layer | Mechanism | Default |
|---|---|---|
| **Platform mode** | `platform_flags.operating_mode_real_money` — `platform_flag()` returns `false` for `pp_purchase_enabled` / `pp_redemption_enabled` / `paid_registration_enabled` / `payout_processing_enabled` / `use_double_entry` unless this is true. `require_real_money_mode()` guard. | **false** (PLAY_MONEY) |
| **Master flag** | `platform_flags.real_money_enabled` — second required condition in `platform_flag()` for every money key. | **false** |
| **Capability flags** | `pp_purchase_enabled`, `pp_redemption_enabled`, `paid_registration_enabled`, `payout_processing_enabled` — each individually required. | **false** |
| **DB / RPC** | `join_tournament` refuses paid entry unless `platform_flag('paid_registration_enabled')`. `settle_tournament` requires `real_money_enabled` **and** `use_double_entry`. `request_payout` requires `pp_redemption_enabled` **and** KYC `verified` (nothing can set `verified` from a client). `trg_tournaments_block_paid` rejects any `entry_fee>0 / prize_amount>0` tournament INSERT/UPDATE in PLAY_MONEY mode. Purchase/payout Edge Functions `requireEnv('PAYSTACK_SECRET_KEY')` → fail closed with no key. | — |
| **UI** | `useIsRealMoneyMode()`: Wallet hides Redeem entirely + shows "play credits, no cash value"; `BetaModeNotice`; tournament-create disables fee/prize fields and the client sends `0`; QuickTournamentModal hides the fee control. | — |

Enabling real money requires **three** server-side flag flips by a SUPER_ADMIN (`operating_mode_real_money`, `real_money_enabled`, and the specific capability), each recorded in `platform_flags.updated_by/updated_at` + `audit_logs`. A single accidental flag flip in an unsafe environment does nothing.

---

## 6. Financial security review (PART G / H / I / J)

Full detail: `verification-kit/GIJ-financial-code-review.md`. Summary:

- **Payments** — browser never determines amount/currency/PP/status; server recomputes from `platform_settings` + re-verifies against Paystack's API before crediting; HMAC-SHA512 raw-body signature, constant-time compare; idempotent + replay-safe; reference collisions in `post_ledger_transaction` now **raise** instead of returning NULL.
- **Payouts** — formal state machine with a DB-enforced transition guard (`payout_transition_ok` + `trg_payout_state_guard`); amount/user/link columns frozen after `requested`; "HTTP 200" never marks `paid` — only the webhook / reconcile does; failed transfers return funds exactly once (`withdrawal_failed` keyed uniquely). Provider transfer code added (`paystack-payout-transfer`), unexercised (B8).
- **Tournament escrow** — `join_tournament` (double-entry) posts `entry_fee_debit` `user_available → tournament_escrow`; **fixed this pass**: previously it wrote the flat ledger and never funded escrow.
- **Settlement** — payouts = `escrow × prize_distribution bps` after platform fee; re-normalised across places that actually have finishers (no silent sweep to the house); refuses settlement with zero eligible finishers; blocked by open disputes; idempotent on `financial_state` + `(kind,reference)` unique; **authz fixed this pass** (admin OR organizer/host/manager only). Reconciliation identity `prizes + fee + remainder = escrow` holds by construction.
- **Refund** — per-participant, per-tournament idempotent; organizer funding returned; `settled` cannot transition to `refund_pending`.
- **Ledger** — append-only (triggers); balanced-transaction deferred constraint + pre-validation; immutable; `service_role`-only writers.
- **Concurrency** — every read-then-write money path takes the appropriate `FOR UPDATE` / unique / idempotency key. **Fixed this pass:** the cross-tournament concurrent-debit race in `join_tournament` (now `FOR UPDATE` on the user row). Cron jobs advisory-locked.
- **Provider webhooks** — HMAC-gated; forged requests bounded (`webhook_rejections`); every event dedup-keyed; RPCs idempotent.

**No path to mint or double-move money was found in the committed schema**, assuming the migrations are applied as written. Two items remain before real money: B14 (organizer can set participant `status`; no money impact — accepted for beta), and load-testing the webhook bound (B13).

---

## 7. Regression coverage for the five prior-pass defects

| Defect (prev pass) | Test / assertion | File |
|---|---|---|
| 1 — `platform_settings` leaked config | `adversarial_test.sql` #6: authenticated sees only the 4 non-sensitive keys | `supabase/tests/adversarial_test.sql` |
| 2 — `settle_tournament` callable by anyone | `adversarial_test.sql` #3: non-admin/non-organizer → `not authorized`; `operating_mode_test.sql` sets up an organizer/admin path | `adversarial_test.sql`, `operating_mode_test.sql` |
| 3 — double-entry join didn't fund escrow | `operating_mode_test.sql`: paid join → `user_available` −fee **and** `tournament_escrow` +fee, exact; `settlement_test.sql` proves the settlement identity | `operating_mode_test.sql`, `settlement_test.sql` |
| 4 — organizer inserts free participants into paid tournaments | `adversarial_test.sql` #5: direct participant INSERT into a paid tournament is denied even for the organizer; `20260904001200` split the policy | `adversarial_test.sql` |
| 5 — ledger unique error masqueraded as idempotent success | `adversarial_test.sql` #1–2: unbalanced legs → clear raise; `(kind,reference)` reuse with a new idempotency key → **raises** (not NULL) | `adversarial_test.sql` |

**These suites have not executed** (no Docker). They are authored to fail if any defect returns and run in CI Tier 2 (`supabase test db`) the moment a Postgres runner exists.

---

## 8. CI evidence — PASSED vs SKIPPED

| Job | Tier | This environment |
|---|---|---|
| `static-checks` (analyze-migrations, stray-SQL, baseline-header) | 1 | **PASSED** — `node scripts/analyze-migrations.mjs` → 0 errors |
| `frontend` (lint, typecheck, build, console.* gate, `readiness:beta`, `readiness:real-money`) | 1 | **PASSED** locally — build ✓, typecheck ✓, lint 0 errors; `readiness:beta` **FAILS as designed** on B1/B2; `readiness:real-money` **FAILS as designed** |
| `security` (gitleaks, `npm audit --audit-level=high`) | 1 | runnable — not run here |
| `database` (db reset ×2, determinism diff, pgTAP, type drift) | 2 | **SKIPPED — ENVIRONMENT UNAVAILABLE** (no Docker). The CI job emits `::warning` and does not report PASS. |
| `e2e` (Playwright) | 2 | **SKIPPED — ENVIRONMENT UNAVAILABLE** (no `TEST_SUPABASE_URL`). |

No skipped job is presented as passing.

---

## 9. External verification kit

`docs/production-readiness/verification-kit/` — executable, in order:

| File | Purpose |
|---|---|
| `README.md` | index + dependency order |
| `A1-missing-schema-inventory.md` | every object the baseline must supply |
| `A3-baseline-input-contract.md` | exact `pg_dump` → sanitize → transform → PASS criteria for the real baseline |
| `K1-database-bootstrap.md` | `db reset` repair loop; determinism + pgTAP PASS criteria (B1, B2) |
| `F-ledger-backfill-review.md` | backfill code review + the reconciliation report template |
| `K2-ledger-reconciliation.md` | run the backfill on a prod restore; numeric PASS (B3) |
| `K3-payment-smoke.md` | 9 Paystack test-mode purchase scenarios + PASS (B9, B13) |
| `K4-payout-smoke.md` | 11 Paystack test-mode payout scenarios + PASS (B8) |
| `K5-tournament-lifecycle.md` | full money lifecycle with per-step balances + 5 reconciliation identities + traceability chain |
| `K6-monitoring.md` | Sentry + operational-alert verification (B10, B11) |
| `K7-production-activation.md` | staged, reversible prod activation P0→P5 |
| `GIJ-financial-code-review.md` | the static Paystack/concurrency/attack-surface review |

**Exact next action once access exists:** `verification-kit/K1` — `supabase start` on a Docker host, then the `supabase db reset --no-seed` repair loop against `20260101000000_legacy_schema_baseline.sql` until it is clean and deterministic and `supabase test db` is green. Everything else is downstream of that.

---

## 10. Remaining blockers

### Internal — still solvable in the repository (no environment needed)
- **B7** — wire `rate_limit_check` + `require_verified_email` into `request_payout` / `fund_tournament` / `settle_tournament` / dispute-create.
- **B14** — route tournament result/placement entry through an evidence-gated RPC; restrict `tournament_participants.status` writes.
- **B15 (partial)** — extend `src/lib/rpc.ts` to `useWallet` + admin financial tooling (full removal needs regenerated types → B2).

### Environment — need a Postgres/Supabase (Docker or a project)
- **B1** validate/repair the candidate baseline (or generate the dump-derived one).
- **B2** apply the chain to staging.
- **B3** run + reconcile the ledger backfill.
- **B8 / B9** exercise payout / purchase in Paystack test mode.
- **B11** enable `pg_cron`/`pg_net`; verify alert routing.
- **B12** stand up a test project; write + run the e2e specs; make CI Tier 2 execute.
- **B13** load-test the webhook bound.
- **B17** enable "Confirm email" in the Supabase Auth settings.

### External — vendor / legal / business
- **B4** Paystack live account + secret + webhook.
- **B5** KYC vendor + integration + age-capture UI.
- **B6** compliance/legal sign-off (NG gaming law, payments, NDPR, 18+, AML/KYC, tax).
- **B10** Sentry project + DSN + source-map upload.
- **B16** canonical domain decision.
- `decision-log.md` D2, D6, D13, D15.

---

## 11. Updated readiness scores (evidence-weighted)

| Layer | Prev | Now | Rationale for the change |
|---|--:|--:|---|
| Payments / Wallet / Economy | 42 | **46** | +double-entry join now funds escrow (was broken); +webhook bound; +payout transition guard; +provider transfer code. Still zero execution. |
| Security | 70 | **78** | +operating-mode triple gate; +payout state-machine DB enforcement; +webhook flood bound; +join concurrency race fixed; **Pass 2:** +abuse guards on payout/fund/settle/dispute; +participant reinstate block; +intra-file FK-ordering analyzer check. Static-only. |
| Compliance readiness | 10 | **12** | +KYC self-assert impossible confirmed; age/mode gates. Vendor + legal still absent. |
| Backend (RPC / functions) | 66 | **68** | +analyzer clean; +guards; unchanged "unrun". |
| Database / migrations | 35 | **44** | +full inventory; +candidate baseline (assembleable, analyzer-clean); +A3 contract; +static analyzer in CI. Still `db reset` unproven → capped. |
| Data integrity / ledger | 58 | **62** | +backfill net-negative handling; +pre-validation already; +accounting-equation regression test. Unrun. |
| Auth | 80 | **82** | +recovery-link robustness; +expired-link UX; +refresh-after-verify. B17 (Auth setting) newly identified. |
| Fraud / abuse | 48 | **60** | +rate_limit wired into join; +payout velocity; +webhook bound; +operating mode; **Pass 2:** rate limits + verified-email now on every money RPC + dispute creation. |
| Testing / QA | 40 | **45** | +3 pgTAP suites (`operating_mode`, `adversarial`, `abuse_guards`); +CI honestly split (skipped ≠ pass); +analyzer intra-file FK check. Still nothing executed. |
| Observability / SRE | 62 | **66** | +notify_ops on job failure + webhook bursts; +ops_config. Sentry still dormant; no alert has fired. |
| DevOps / deployment | 72 | **76** | +readiness gates; +CI Tier split; +K7 staged activation; +baseline generator/contract. |
| Frontend | 85 | **85** | play-money coherence + auth pages; net neutral on the score. |
| SEO | 70 | **70** | unchanged (domain still a decision). |

### Overall: **~60 / 100** (evidence-weighted), up from ~52 (Pass 1: ~58; Pass 2: +2).

The rise reflects: architecture completeness, a **closed set of internal design gaps** (zero repository-controlled blockers now `open`), real repository quality (analyzer with intra-file FK checks, readiness gates, verification kit), and 7 real defects fixed across the two passes. It does **not** reflect any live verification — Database, Payments, Payout, KYC, Compliance, and SRE-monitoring all remain unverified and score accordingly. Per the brief's ceiling: >85 needs integration-test evidence, >90 needs a staging money lifecycle — neither exists, so ~60 is the honest cap. Further internal work would move the score only marginally; the next real gains require a Postgres environment.

---

## 12. Next action

**Get any Postgres environment and run `verification-kit/K1`:** on a Docker host, `supabase start`, then loop `supabase db reset --no-seed` against `20260101000000_legacy_schema_baseline.sql`, repairing each failure (the legacy scripts have overlapping policies and the reconstructed `profiles` may not match prod), until the reset is clean, a second reset yields an empty `supabase db diff`, and `supabase test db` passes all pgTAP suites (rls_financial, ledger_invariants, join_tournament, settlement, role_boundaries, adversarial, operating_mode, abuse_guards). Then regenerate `src/types/database.ts`, apply the chain to a staging project, and proceed to `K2` (ledger reconciliation) **before** any payment testing.

Until that first `db reset` succeeds, PulsePlay is **not** deployable even as a play-money beta.
