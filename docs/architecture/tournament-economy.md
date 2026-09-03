# Tournament Economy — Architecture

**Status:** Phase 2 design. Depends on `docs/architecture/financial-ledger.md`.
Schema authored in `supabase/migrations/20260904000400_phase2_tournament_economy.sql` (not applied).

---

## 1. Funding models

Every tournament declares exactly one funding model at creation. The prize a
tournament advertises must be backed by real escrow before registration opens.

### A. Organizer-funded
- Organizer sets a fixed `prize_amount`.
- On **publish**, `fund_tournament()` posts `organizer_funding`: `user_available → tournament_escrow` for the full `prize_amount + platform_fee`. If the organizer's balance is insufficient, publish fails.
- Entry fee (if any) also flows into `tournament_escrow` and, at settlement, into `platform_revenue` (it does not inflate the prize unless the organizer opted into "entry fees add to pool").
- On **cancellation**, `organizer_funding_return` sends the escrow balance back to the organizer; participants are refunded their entry fees first.

### B. Entry-fee-funded
- No fixed prize. `prize_pool = f(confirmed_paid_participants)`.
- Server formula (single source of truth, `tournament_prize_pool(tournament_id)`):
  ```
  gross      = Σ entry_fee_debit into escrow
  platform_fee = round(gross * platform_fee_bps / 10000)
  prize_pool = gross - platform_fee
  ```
  `platform_fee_bps` is a per-tournament column defaulting to a platform setting (e.g. 1000 = 10%).
- **Minimum viability:** `min_participants` (default 4). If registration closes below it, the tournament auto-cancels and every entry fee is refunded in full (no fee kept).
- The UI must show "Prize pool grows with entries — currently ₦X" and never a guaranteed figure.

### C. Hybrid
- Only if explicitly enabled per tournament (`allow_hybrid_funding` platform flag). Organizer seeds a guaranteed floor via model A; entry fees top it up via model B. Settlement pays `max(guaranteed_floor, entry_fee_pool_after_fee)`.

---

## 2. Financial state machine (`tournaments.financial_state`)

```
draft
  │  create
  ▼
funding_pending ──(fund_tournament ok)──► funded ──(open_registration)──► registration_open
  │                                                                          │
  │ (organizer abandons)                                    (registration_closes reached
  ▼                                                          OR organizer locks)
cancelled ◄───────────────────────────────────────────────► locked
  ▲                                                                          │
  │ (min_participants not met at lock — auto)                                │ (bracket complete,
  │                                                                          │  dispute window closed)
  │                                                                          ▼
refund_pending ──(refund_tournament ok)──► refunded            settlement_pending
                                                                            │ (settle_tournament ok)
                                                                            ▼
                                                                          settled
```

Rules:
- Legal transitions only; `advance_tournament_financial_state()` rejects anything else and is the *only* writer of the column.
- `registration_open → locked` is also reachable by the scheduled `lock_due_tournaments()` job.
- `locked → settlement_pending` requires: bracket/standings final **and** `now() > last_match_completed_at + result_dispute_window` **and** no open disputes.
- `settlement_pending → settled` is `settle_tournament()`, idempotent on `financial_state`.
- Any state → `cancelled`/`refund_pending` is admin-only (`is_platform_admin`) or the auto-cancel path.

The public tournament `status` (`upcoming`/`ongoing`/`completed`/`cancelled`) is derived from `financial_state` + bracket progress; it is presentation only.

---

## 3. Settlement (`settle_tournament(p_tournament_id, p_idempotency_key)`)

`SECURITY DEFINER`, admin-or-system, `search_path` pinned. Steps, all in one txn:

1. `platform_flag('real_money_enabled')` must be true (else no-op with a clear error). Lock the `tournaments` row `FOR UPDATE`.
2. Assert `financial_state = 'settlement_pending'`. If already `settled`, return the stored result (idempotent).
3. Load the final standings. Reject if standings are not final or a dispute is open.
4. Compute allocation from `prize_distribution` (a per-tournament JSON like `[{place:1,bps:6500},{place:2,bps:2500},{place:3,bps:1000}]`, validated to sum to 10000). Winners come from `leaderboard_entries` / standings, not from free text.
5. Assert `Σ allocations + platform_fee ≤ tournament_escrow.balance`. Never distribute more than is funded.
6. Post one `ledger_transaction` of kind `settle` containing: `platform_fee` (escrow → platform_fee), and one `prize_payout` sub-entry per winner (escrow → winner `user_available`), each with `reference = 'tournament:'||id||':prize:'||user_id` (unique).
7. Any escrow dust remaining (rounding) → `platform_revenue`.
8. Set `financial_state = 'settled'`, write `tournaments.settled_at`.
9. Insert `outbox_events` rows for winner notifications + GamerCred award (GamerCred is computed by a separate consumer, never inline).
10. Return `{ settled: true, payouts: [...], platform_fee, escrow_remaining: 0 }`.

**No organizer or admin types a prize amount at settlement.** The amount is `escrow × distribution_bps`.

---

## 4. Refunds (`refund_tournament(p_tournament_id, p_reason, p_idempotency_key)`)

Admin-or-auto. One canonical path for cancellation.

1. Lock tournament row. Assert `financial_state IN ('locked','registration_open','funded','refund_pending')`.
2. Set `refund_pending`.
3. For each participant with a settled `entry_fee_debit` and no prior `entry_fee_refund`: post `entry_fee_refund` (escrow → `user_available`), keyed `reference = 'tournament:'||id||':refund:'||user_id` (unique → exactly once, safe to re-run).
4. If organizer-funded: post `organizer_funding_return` for the remaining escrow (after participant refunds) back to the organizer, keyed once.
5. Fees are **not** retained on cancellation unless `tournaments.cancellation_fee_bps > 0` and legal/T&C review has approved it (default 0).
6. When escrow balance reaches 0 and all keyed refunds exist → `financial_state = 'refunded'`.
7. Partial-failure safe: the function is fully idempotent and resumable; a scheduled `finish_pending_refunds()` job retries stuck ones.

---

## 5. Join / withdraw (Phase 1 RPCs, upgraded here)

- `join_tournament()` gains: post `entry_fee_debit` (`user_available → tournament_escrow`) instead of the flat `pulsepoints_ledger` row, once `use_double_entry` is on. Everything else (locking, idempotency, capacity, flag gate) already implemented in Phase 1.
- `withdraw_from_tournament()` gains: post `entry_fee_refund` from escrow; enforce a withdraw window (`registration_closes` or `starts_at − X`), and a `withdraw_fee_bps` (default 0). Currently it refunds 100% with no window — that policy is made explicit here and configurable.

---

## 6. Loyalty / PP earn (replaces the removed +10 trigger)

- `award_join_loyalty(user_id, tournament_id)` called *inside* `join_tournament()`, not a table trigger.
- Cap: at most `loyalty_join_grant` PP (default 0 at launch — **off**), at most once per (user, tournament), at most `loyalty_daily_cap` PP/user/day.
- Grants are `promo_grant` transactions (credit `user_available` + `promo_liability`) so they are visible as non-redeemable.

---

## 7. Organizer playing their own paid tournament

Disallowed by default. `join_tournament()` rejects a join where `auth.uid() = tournaments.created_by` **and** `entry_fee > 0` **and** funding model is B/C, unless `tournaments.allow_organizer_entry = true` and the organizer pays the fee like everyone else. (Phase 1's staff-write RLS policy still lets an organizer *seed* participants for bracket management; it must not be used to self-enter a paid event — enforced in the RPC, and a QA test covers it.)

---

## 8. Open decisions (tracked in `docs/production-readiness/decision-log.md`)

| # | Decision needed | Interim default |
|---|---|---|
| D1 | `platform_fee_bps` value | 1000 (10%) |
| D2 | Are entry fees added to the prize pool or kept as revenue (model A)? | kept as revenue; organizer opt-in to add |
| D3 | `min_participants` for entry-fee-funded | 4 |
| D4 | Withdraw window + `withdraw_fee_bps` | full refund until `registration_closes`, 0 fee |
| D5 | `result_dispute_window` before settlement | 48h from last match |
| D6 | Cancellation fee retention | 0 (needs legal review) |
| D7 | Launch value of `loyalty_join_grant` | 0 (off) |
| D8 | `prize_distribution` default | `[{place:1,bps:7000},{place:2,bps:2000},{place:3,bps:1000}]` |
