# Service-Role / Paystack Secret Key Exposure

Treat as **SEV1** the moment exposure is plausible (key in a client bundle, a
log, a screenshot, a public repo, a support ticket, a third-party breach).

## Immediate

1. `emergency-economy-shutdown.md` — flip `real_money_enabled` off.
2. **Rotate the key now:**
   - Supabase: Dashboard → Project Settings → API → *Reset service_role key*.
     Update `SUPABASE_SERVICE_ROLE_KEY` in Vercel + Edge Function secrets.
   - Paystack: Dashboard → Settings → API Keys & Webhooks → *Roll secret key*.
     Update `PAYSTACK_SECRET_KEY` Edge Function secret. Re-set the webhook.
3. Redeploy Edge Functions so they pick up the new secrets.
4. Invalidate the exposure source (delete the log, rotate the repo history,
   revoke the third-party token).

## Assess damage (service_role can bypass RLS entirely)

```sql
-- unexpected writes in the exposure window
select * from public.ledger_transactions where created_at between :t0 and :t1 order by created_at;
select * from public.payout_requests   where created_at between :t0 and :t1;
select * from public.profiles where updated_at between :t0 and :t1 and role in ('ADMIN','SUPER_ADMIN');
```

- Any payout `processing`/`paid` you can't tie to a legitimate `request_payout`
  → try to recall the Paystack transfer; reverse with compensating txns.
- Any role escalation → revert, ban, force-signout (`auth.users` → revoke sessions).

## After

- Confirm the key is not referenced anywhere in `src/`, `dist/`, `.env*`,
  `vercel.json`, CI logs. `git grep -i service_role_key`.
- Add a gitleaks rule if the leak vector was a file pattern.
- Postmortem; add a CI check that fails the build if the service-role key
  string shape appears in `dist/`.
