# Runbooks

Operational procedures. Each is self-contained; assume the reader is on-call at
3am with DB access and the Supabase/Paystack dashboards.

| Runbook | When |
|---|---|
| [emergency-economy-shutdown.md](emergency-economy-shutdown.md) | Any suspicion money is moving wrongly |
| [ledger-reconciliation.md](ledger-reconciliation.md) | Before enabling redemption; after any SEV1; monthly close |
| [suspected-pp-minting.md](suspected-pp-minting.md) | Balances look inflated; audit finds non-system ledger rows |
| [incorrect-wallet-balance.md](incorrect-wallet-balance.md) | A user reports a wrong balance |
| [payout-stuck.md](payout-stuck.md) | `payout_requests` stuck in `processing`/`approved` |
| [webhook-backlog.md](webhook-backlog.md) | `payment_events.processed_at` piling up |
| [duplicate-payment.md](duplicate-payment.md) | User charged twice / credited twice |
| [paystack-outage.md](paystack-outage.md) | Paystack API failing |
| [tournament-settlement-dispute.md](tournament-settlement-dispute.md) | Settlement contested after payout |
| [service-role-key-exposure.md](service-role-key-exposure.md) | `SUPABASE_SERVICE_ROLE_KEY` / `PAYSTACK_SECRET_KEY` may have leaked |
