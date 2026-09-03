// POST /functions/v1/paystack-payout-status  { transfer_code }
// Internal (reconcile cron). Verifies a transfer against Paystack and drives the
// payout to its terminal state via complete_payout() / fail_payout() (both
// idempotent). Recovers state when a transfer webhook was lost.

import { json, paystack, serviceClient } from '../_shared/paystack.ts';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  const auth = req.headers.get('Authorization') ?? '';
  const db = serviceClient();
  const { data: cronBearer } = await db.from('ops_config').select('value').eq('key', 'cron_bearer').single();
  const ok = auth === `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}` ||
             (cronBearer?.value && auth === `Bearer ${cronBearer.value}`);
  if (!ok) return json({ error: 'unauthorized' }, 401);

  let code: string;
  try { code = String((await req.json()).transfer_code); if (!code) throw 0; }
  catch { return json({ error: 'transfer_code required' }, 400); }

  try {
    const res = await paystack(`/transfer/verify/${encodeURIComponent(code)}`);
    const status: string = res.data?.status;
    if (status === 'success') {
      await db.rpc('complete_payout', { p_transfer_code: code, p_reason: 'reconciled' });
      return json({ ok: true, resolved: 'paid' });
    }
    if (status === 'failed' || status === 'reversed' || status === 'abandoned') {
      await db.rpc('fail_payout', { p_transfer_code: code, p_reason: `reconciled: ${status}` });
      return json({ ok: true, resolved: 'failed' });
    }
    // pending / otp / processing — leave as-is
    return json({ ok: true, resolved: 'still_pending', status });
  } catch (e) {
    return json({ ok: false, error: String(e) }, 502);
  }
});
