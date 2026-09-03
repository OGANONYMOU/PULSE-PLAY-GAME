# Incident Response

## Severity

| Sev | Definition | Examples | Response |
|---|---|---|---|
| **SEV1** | Money is being lost / created incorrectly, or user funds are at risk | PP minting in the wild, double payouts, escrow deficit, service-role key leak | Page on-call + eng lead immediately. Consider the emergency economy shutdown (below). |
| **SEV2** | A money flow is broken but not losing funds | purchases not crediting, settlement failing, webhook backlog | Page on-call. |
| **SEV3** | Degraded, no financial risk | slow pages, one admin screen broken, elevated 4xx | Ticket, next business day. |

## First 10 minutes (SEV1/SEV2)

1. **Contain.** If money integrity is in doubt, run the emergency economy
   shutdown: `select public.set_platform_flag('real_money_enabled', false);`
   (SUPER_ADMIN). This blocks purchase, redemption, paid entry, and settlement
   server-side. Free tournaments keep working.
2. **Freeze deploys.** Announce in the incident channel.
3. **Snapshot.** `pg_dump` the DB (or trigger a PITR marker). Do not mutate data
   while investigating.
4. **Assign** an incident lead + a scribe. Timeline everything.

## Investigation aids

- `select * from public.payment_events where signature_valid = false order by created_at desc;`
- `select * from public.ledger_account_balances where kind='user_available' and balance_minor < 0;`
- Reconstruct a user's balance: `select * from public.ledger_entries e join public.ledger_accounts a on a.id=e.account_id where a.owner_user_id = :uid order by e.created_at;`
- Per-tournament escrow: `select * from public.ledger_account_balances where tournament_id = :tid;`
- Recent admin actions: `select * from public.audit_logs order by created_at desc limit 100;`

## Recovery

- Corrections are **compensating `admin_adjustment` transactions** with a
  `metadata.reason` and the incident id — never `UPDATE`/`DELETE` on ledger rows
  (the triggers block it anyway).
- If a bad migration is implicated: restore from the step-3 snapshot, re-apply
  migrations up to the last good one.

## Postmortem (within 3 business days, blameless)

Sections: timeline, impact (users + PP + ₦), root cause, what detected it, what
delayed detection/resolution, action items with owners + dates. File under
`docs/postmortems/YYYY-MM-DD-slug.md`.
