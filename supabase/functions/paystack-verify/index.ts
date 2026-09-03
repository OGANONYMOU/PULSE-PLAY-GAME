// POST /functions/v1/paystack-verify  { reference }
// Server-side re-verification of a Paystack transaction against their API.
// Called by the webhook before granting value, and by the reconciliation job.
// Returns { ok: boolean, status, amount_kobo } — never grants value itself.

import { json, paystack, serviceClient } from '../_shared/paystack.ts';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  // Internal-only: service key or the cron bearer. Grants nothing, but keep it
  // off the open internet.
  const auth = req.headers.get('Authorization') ?? '';
  const _db = serviceClient();
  const { data: cb } = await _db.from('ops_config').select('value').eq('key', 'cron_bearer').single();
  if (auth !== `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}` &&
      !(cb?.value && auth === `Bearer ${cb.value}`)) {
    return json({ error: 'unauthorized' }, 401);
  }

  let reference: string;
  try { reference = String((await req.json()).reference); if (!reference) throw 0; }
  catch { return json({ error: 'reference required' }, 400); }

  const db = serviceClient();
  const { data: payment } = await db.from('payments')
    .select('amount_kobo, status, user_id').eq('provider_reference', reference).single();
  if (!payment) return json({ ok: false, error: 'unknown reference' }, 404);

  try {
    const res = await paystack(`/transaction/verify/${encodeURIComponent(reference)}`);
    const d = res.data ?? {};
    const ok =
      d.status === 'success' &&
      Number(d.amount) === Number(payment.amount_kobo) &&
      (d.currency ?? 'NGN') === 'NGN';
    return json({ ok, status: d.status, amount_kobo: d.amount, expected_kobo: payment.amount_kobo });
  } catch (e) {
    return json({ ok: false, error: String(e) }, 502);
  }
});
