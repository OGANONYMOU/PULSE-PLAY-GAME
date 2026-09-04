# G / I / J — Financial Code Review (static, no execution)

Reviewed the committed repo state as of the PART-A..H commits. Nothing here
was executed against Postgres or Paystack.

---

## G — Paystack code security review

### `_shared/paystack.ts`
| Check | Finding |
|---|---|
| Secret handling | `PAYSTACK_SECRET_KEY` via `requireEnv()` only; never returned, never logged. `serviceClient()` uses `SUPABASE_SERVICE_ROLE_KEY` from env. ✅ |
| Signature verification | HMAC-SHA512 of the **raw** body (`verifyPaystackSignature`), header `x-paystack-signature`. ✅ matches Paystack's documented scheme. |
| Constant-time compare | Yes — length check then XOR-accumulate loop; no early return. ✅ |
| Provider API auth | `Authorization: Bearer <secret>` on every call; `paystack()` throws on `!res.ok` or `body.status === false`. ✅ |
| SSRF / user-controlled URLs | All Paystack URLs are string-built from a constant `PAYSTACK_BASE` + fixed paths + `encodeURIComponent(reference)`. No user-supplied host/path. ✅ |
| CORS | `Access-Control-Allow-Origin` from `APP_ORIGIN` env (falls back to `*` — tighten in prod by always setting `APP_ORIGIN`). ⚠️ minor |

### `paystack-purchase-init`
| Check | Finding |
|---|---|
| Auth | `callerUserId(req)` (verifies the user JWT). ✅ |
| Amount source of truth | Client sends `amount_kobo`; `create_pending_purchase` validates it against `platform_settings.purchase` min/max and computes `pp_amount` server-side. The browser's PP number is never trusted. ✅ |
| Currency | Hard-coded `NGN` in the init call and re-checked in `paystack-verify`. ✅ |
| Reference generation | `pp_<uid8>_<ts>_<rand8>` server-side; stored in `payments` with a `unique (provider, provider_reference)`. ✅ |
| Kill switch | Checks `platform_flag('pp_purchase_enabled')` (now triple-gated) before reserving. ✅ |
| Timeout / failure | On any Paystack init error → `fail_purchase(ref)` reverses the `purchase_pending` hold, returns 502. Recoverable. ✅ |
| Metadata trust | Sends `metadata.user_id` etc. to Paystack but never **reads** metadata back for authority (uses our `payments` row). ✅ |

### `paystack-verify`
| Check | Finding |
|---|---|
| Auth | Now requires service key or `cron_bearer` (was open — fixed PART-12). ✅ |
| Grants value? | No — read-only compare (`d.status==='success' && d.amount===payments.amount_kobo && currency==='NGN'`). ✅ |

### `paystack-webhook`
| Check | Finding |
|---|---|
| Raw body before parse | ✅ `req.text()` first. |
| Invalid signature | **Fixed PART-G:** rejected immediately, aggregate `record_webhook_rejection('invalid_signature')` — no per-request row. Bounded. ✅ |
| Duplicate delivery | `payment_events` unique on `provider_event_id`; duplicate insert → ack + stop. ✅ |
| Re-verify before crediting | `charge.success` calls `paystack-verify` and only proceeds on `ok === true`; else `{ok:true, note:'awaiting verification'}` (fails closed). ✅ |
| Unknown reference | `complete_purchase` raises `unknown reference`; event stays unprocessed for reconcile. ✅ |
| Status transitions | Delegates to idempotent RPCs (`complete_purchase` / `fail_purchase` / `complete_payout` / `fail_payout`). ✅ |
| `providerEventId` fallback | `${event}:${data.reference}` when no id — two distinct events for the same reference+type would collide. Low risk for `charge.*` (one per ref). Documented (B-note). ⚠️ minor |

### `paystack-payout-transfer` / `paystack-payout-status`
| Check | Finding |
|---|---|
| Auth | service key or `cron_bearer` only. ✅ |
| Recipient ownership | Recipient created from `payout_requests.bank_code` + `account_number` (stored last-4 after verification in `request_payout`; **full number must be captured + validated at request time by the KYC/bank-verify step — not yet built, B5**). ⚠️ depends on B5 |
| "Sent HTTP 200" ≠ completed | `paystack-payout-transfer` calls `mark_payout_processing` **before** `/transfer`, and does **not** mark complete/fail on the transfer response — only the webhook / `paystack-payout-status` reconcile move it terminal. ✅ |
| Timeout after initiation | Payout stays `processing`; `paystack-payout-status` (reconcile cron) resolves via `/transfer/verify`. ✅ design; unexercised. |
| Insufficient platform balance | `/transfer` errors → payout stuck `processing` → reconcile shows failed. **No pre-check and no dedicated alert.** ⚠️ add a balance pre-check + `notify_ops` (follow-up, tracked). |

**G verdict:** no browser value determines financial authority; secrets are handled correctly; signature verification is right. Residual: CORS `*` fallback, `providerEventId` fallback collision, payout depends on the unbuilt bank-verify step (B5), no platform-balance pre-check.

---

## I — Concurrency review (read-then-write money flows)

| Flow | Read-then-write | Protection | OK? |
|---|---|---|---|
| Join — capacity | count active participants → insert | `select … from tournaments where id = … for update` at the top; the count + insert happen while the tournament row is locked, so two joiners serialize | ✅ |
| Join — balance | `user_spendable_balance` → `post_ledger_transaction(entry_fee_debit)` | **FIXED** — `join_tournament` now does `perform 1 from public.profiles where id = v_uid for update;` in the paid branch, so two concurrent paid joins into *different* tournaments serialize on the user row. (Lock order tournaments→profiles is consistent with the other flows; no deadlock cycle.) ✅ |
| Withdraw — refund | status check → refund txn | `select … from tournament_participants where … for update` + status guard (`if v_part.status in ('withdrawn','dropped') then raise`) | ✅ |
| Settlement | state check → distribute | `select … from tournaments … for update` + `financial_state = 'settlement_pending'` assertion + `(kind,reference)='tournament:X:settle'` unique | ✅ |
| Refund (bulk) | per-participant | `(kind,reference)='tournament:X:refund:user'` unique → exactly once even under concurrent job runs | ✅ |
| Purchase complete | state check → credit | `select … from payments … for update` + early-return if `completed` + `purchase_completed:<ref>` idempotency | ✅ |
| Payout reserve | balance → reserve | `perform 1 from public.profiles where id = v_uid for update` + daily velocity under the lock | ✅ |
| Payout processing | state check → debit | `select … from payout_requests … for update` + `state='approved'` assertion + `payout_debit:<id>` idempotency + (PART-H) transition-guard trigger | ✅ |
| Cron jobs | — | `run_job()` `pg_try_advisory_lock(hashtext(job_name))` → overlapping runs skip | ✅ |

**One follow-up:** add `FOR UPDATE` on the joining user's `profiles` row in `join_tournament` to close the cross-tournament concurrent-debit race. (Low exploitability — needs two open paid tournaments and precise timing — but it is a genuine hole. Not a beta blocker; must be fixed before real money. Tracked.)

---

## J — Attack-surface re-audit (static)

| Attempt | Result |
|---|---|
| Mint PP (direct ledger/balance write) | Blocked — writes revoked from anon/authenticated; append-only triggers; `post_ledger_transaction` service_role-only. |
| Spend the same PP twice | `tournament_join_requests` PK + `entry:<crid>` ledger idempotency + tournament `FOR UPDATE`. Cross-tournament race noted in I (follow-up). |
| Join without paying | `tournament_participants` INSERT: staff/admin + **free-tournament only**; regular users → RPC (charges). |
| Join a full tournament | `FOR UPDATE` + active-count check. |
| Settle twice / settle as a non-organizer | State guard + reference unique; **PART-12** added `is_platform_admin OR organizer OR host/manager` check. |
| Change prize amounts | Settlement math = escrow × bps; `prize_amount` not read at settlement; `trg_tf_state_guard` restricts `financial_state`. |
| Refund twice / refund + prize | `(kind,reference)` uniques; `settled` can't transition to `refund_pending`; withdrawers aren't in `leaderboard_entries`. |
| Withdraw twice | status guard. |
| Forge payment/payout completion | `complete_*` service_role-only; webhook HMAC-gated + re-verify. |
| Moderator → admin | `is_platform_admin` excludes MODERATOR (client + DB); routes split; RPCs use it. |
| Bypass feature flags | `platform_flag()` triple-gate; `require_real_money_mode()`; `trg_tournaments_block_paid`. |
| Bypass KYC (self-assert verified) | `kyc_status` writes revoked; no policy. |
| Call privileged RPCs directly | `revoke all from public` + `grant … to service_role` on every internal RPC. User-facing money RPCs check authz in-body. |
| Exploit an Edge Function without the frontend | purchase-init needs user JWT; webhook needs HMAC; verify/payout-* need service key or cron_bearer. |
| Replay signed provider events | `payment_events` unique + idempotent RPCs. |
| Create an unbalanced ledger transaction | `post_ledger_transaction` pre-validates + deferred constraint trigger. |
| Read secrets from a table | **PART-12:** `platform_settings` reads restricted to 4 non-sensitive keys; `ops_config` admin-only; secrets not in any table. |
| Illegal payout state jump | **PART-H:** `trg_payout_state_guard` + `payout_transition_ok()` + frozen amount/link columns. |
| Flood the webhook to bloat storage | **PART-G:** bounded aggregate. |
| Organizer sets a paid participant's `status='winner'` | Possible via `tp_staff_modify` (UPDATE). **No money impact** (settlement reads `leaderboard_entries`). Accepted for beta; P2 (B14) — proper fix is routing results through an evidence-gated RPC. |

**Nothing found that mints or double-moves money in the current committed schema, given the migrations are applied as written.** Two follow-ups before real money: the `join_tournament` cross-tournament `FOR UPDATE` (I), and B14. Both are pgTAP-testable once a DB exists.
