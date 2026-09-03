# Financial Ledger — Architecture

**Status:** Phase 2 design. Schema authored in `supabase/migrations/20260904000300_phase2_accounts_ledger.sql` (not yet applied).
**Supersedes:** the flat `pulsepoints_ledger` (kept as a compatibility read source during migration; see §7).

---

## 1. Principles

1. **Server-authoritative.** No balance is ever computed in, or written from, the browser. Every mutation is a `SECURITY DEFINER` RPC or an Edge Function running with the service role.
2. **Double-entry.** Every movement of value is a *balanced transaction*: the sum of debits equals the sum of credits. Value is never created or destroyed inside the system — it moves between accounts.
3. **Append-only.** `ledger_transactions` and `ledger_entries` are immutable. Corrections are new, compensating transactions that reference the original.
4. **Integer minor units.** All amounts are `bigint` minor units (PulsePoints are whole units; ₦ is stored in kobo at the payment boundary only). No floating point anywhere.
5. **Idempotent.** Every value-moving call carries an `idempotency_key`. Re-submitting a key returns the original result and moves no additional value.
6. **Auditable.** Every transaction records `kind`, `reference`, `created_by`, and `metadata`. The full history reconstructs every balance at any point in time.

---

## 2. Accounts

`ledger_accounts` — one row per (kind, scope). `normal_side` is the side that *increases* the account.

| kind | scope | normal_side | meaning |
|---|---|---|---|
| `user_available` | one per user | credit | spendable PulsePoints |
| `user_pending` | one per user | credit | reserved for an in-flight payout / hold; not spendable |
| `tournament_escrow` | one per tournament | credit | funds committed to a tournament's prize pool (entry fees + organizer funding) |
| `platform_fee` | singleton | credit | fees earned by the platform (rake) |
| `platform_revenue` | singleton | credit | net platform revenue after settlement |
| `external_clearing` | singleton | debit | counterparty for money entering/leaving via Paystack (a clearing/suspense account) |
| `payout_pending` | singleton | credit | value that has left `user_available`/`user_pending` and is awaiting Paystack transfer confirmation |
| `refund_clearing` | singleton | debit | counterparty for refunds in flight |
| `promo_liability` | singleton | credit | promotional PP the platform has granted; tracked separately because it is **not** cash-redeemable |
| `admin_adjustment` | singleton | debit | counterparty for manual corrections; every use requires a reason + actor |

A user's **spendable balance** = balance of their `user_available` account.
A tournament's **funded prize pool** = balance of its `tournament_escrow` account.

Promotional grants credit `user_available` *and* `promo_liability`; at redemption time the redeemable amount is `user_available − (promo portion still outstanding)`. The promo split is tracked per user in `user_promo_ledger` (see migration).

---

## 3. Transactions

`ledger_transactions(id, kind, reference, idempotency_key UNIQUE, created_by, metadata jsonb, created_at)`

`kind` is a closed enum — clients never supply free-text:

| kind | debit → credit | trigger |
|---|---|---|
| `purchase_pending` | `external_clearing` → `user_pending` | Paystack init verified; funds not yet confirmed |
| `purchase_completed` | `user_pending` → `user_available` | Paystack webhook `charge.success` verified |
| `purchase_failed` | reverses `purchase_pending` | webhook failure / expiry / reconciliation |
| `entry_fee_debit` | `user_available` → `tournament_escrow` | `join_tournament()` |
| `entry_fee_refund` | `tournament_escrow` → `user_available` | `withdraw_from_tournament()` / cancellation |
| `organizer_funding` | `user_available` → `tournament_escrow` | organizer funds a prize on publish |
| `organizer_funding_return` | `tournament_escrow` → `user_available` | cancellation of an organizer-funded event |
| `platform_fee` | `tournament_escrow` → `platform_fee` | at settlement, the rake |
| `prize_payout` | `tournament_escrow` → `user_available` (winner) | `settle_tournament()` |
| `withdrawal_reserve` | `user_available` → `user_pending` | redemption requested & validated |
| `withdrawal_debit` | `user_pending` → `payout_pending` | Paystack transfer initiated |
| `withdrawal_completed` | `payout_pending` → `external_clearing` | transfer `success` webhook |
| `withdrawal_failed` | `payout_pending` → `user_available` | transfer `failed`/`reversed` webhook |
| `promo_grant` | `promo_liability` → `user_available` | admin / campaign |
| `admin_adjustment` | `admin_adjustment` ↔ `user_available` | manual correction, reason required |

Every `kind` has a fixed shape; the RPC that creates it validates the accounts, amounts, and preconditions.

---

## 4. Invariants (enforced + tested — see `supabase/tests/`)

| # | Invariant | Enforcement |
|---|---|---|
| I1 | Each transaction balances: `Σ debit = Σ credit` | `AFTER` constraint trigger on `ledger_entries`, deferred to statement end |
| I2 | Entry amount > 0 | `CHECK (amount_minor > 0)` |
| I3 | `user_available` never < 0 | row lock + explicit check in every debiting RPC; monitored by a scheduled invariant job |
| I4 | `tournament_escrow` never < 0; settlement + refunds never exceed it | `settle_tournament()` / refund RPC check escrow balance under `FOR UPDATE` |
| I5 | An `idempotency_key` credits value at most once | `UNIQUE` on `ledger_transactions.idempotency_key` |
| I6 | A Paystack `reference` / event id is processed at most once | `UNIQUE` on `payment_events.provider_event_id` and `payments.provider_reference` |
| I7 | A tournament settles at most once | `settle_tournament()` checks `tournaments.financial_state = 'settlement_pending'` under `FOR UPDATE`, sets `settled` |
| I8 | An entry fee is charged at most once per (user, tournament) active registration | `uq` partial index on `pulsepoints`-era `once_per_ref` + `entry_fee_debit` guarded by participant status |
| I9 | A prize is paid at most once per (user, tournament) | `prize_payout` transaction `reference = 'tournament:'||id||':prize:'||user` + `UNIQUE` on `(kind, reference)` |
| I10 | A failed withdrawal returns funds exactly once | `withdrawal_failed` keyed on the transfer id; `UNIQUE (kind, reference)` |
| I11 | Ledger rows are immutable | `BEFORE UPDATE OR DELETE` trigger raises on `ledger_transactions` + `ledger_entries` |
| I12 | Admin adjustments carry a reason + actor | `CHECK (metadata ? 'reason')` and `created_by NOT NULL` for `kind = 'admin_adjustment'` |

---

## 5. Balances

`ledger_account_balances` (view):

```sql
select a.id as account_id, a.kind, a.owner_user_id, a.tournament_id,
       coalesce(sum(case when e.direction = a.normal_side then e.amount_minor
                         else -e.amount_minor end), 0) as balance_minor
from ledger_accounts a
left join ledger_entries e on e.account_id = a.id
group by a.id;
```

Hot-path reads (a user's spendable balance) go through `user_spendable_balance(uuid)` which sums only that user's `user_available` entries with an index on `ledger_entries(account_id)` — O(rows for one account), acceptable at launch scale. If entry volume per user grows large, add a periodically-materialised `account_balance_snapshots(account_id, as_of, balance_minor)` and sum only entries after `as_of`. Do **not** introduce a mutable `balance` column as the source of truth.

---

## 6. Concurrency

- Every debiting RPC takes `SELECT ... FOR UPDATE` on the relevant scope row (`profiles` row for user debits, `tournaments` row for escrow) before reading the balance, so check-then-write is race-free.
- Webhook handlers are serialised per `reference` via `pg_advisory_xact_lock(hashtext(reference))`.
- All money RPCs are `SECURITY DEFINER`, `SET search_path = pg_catalog, public, pg_temp`, and check `platform_flag('real_money_enabled')` (+ the specific flag) first.

---

## 7. Migration from `pulsepoints_ledger`

1. Phase 1 already locked `pulsepoints_ledger` to append-only / system-write.
2. This migration creates the new tables and a `user_available` account per existing profile.
3. A one-off backfill (`supabase/migrations/…_phase2_backfill.sql`, authored separately, run manually after the integrity review in `docs/runbooks/ledger-reconciliation.md`) posts, per user, a single `admin_adjustment` transaction crediting `user_available` with **the reconciled** `sum(delta)` — *not* the raw sum, because the raw sum may include P0-1 minted value.
4. Until backfill + reconciliation are signed off, `real_money_enabled` stays `false`; `user_spendable_balance()` falls back to the locked `pulsepoints_ledger` sum so free-tournament flows keep working.
5. After sign-off, flip a `use_double_entry` flag; `join_tournament()` / `withdraw_from_tournament()` switch to posting `ledger_transactions`. `pulsepoints_ledger` becomes read-only history.

---

## 8. What this explicitly does NOT do at launch

- No multi-currency. PulsePoints only, NGN settlement only at the Paystack boundary.
- No interest, lending, or negative balances.
- No partial/streaming settlement — a tournament settles in one transaction.
- No user-to-user transfers.
