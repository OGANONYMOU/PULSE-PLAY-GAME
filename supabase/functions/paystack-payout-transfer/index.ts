// POST /functions/v1/paystack-payout-transfer  { payout_id }
// Internal (cron / admin worker). For an APPROVED payout_request:
//   1. create/reuse a Paystack transfer recipient
//   2. move reserved -> payout_pending via mark_payout_processing()
//   3. initiate the Paystack transfer
// Idempotent: mark_payout_processing() is a no-op once state='processing', and
// we key the recipient by (bank_code, account_number). Provider-confirmed
// finality comes from the transfer webhook, never from this response.

import { json, paystack, serviceClient } from '../_shared/paystack.ts';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  // Internal auth: a cron bearer or the service key. Not a user JWT.
  const auth = req.headers.get('Authorization') ?? '';
  const db = serviceClient();
  const { data: cronBearer } = await db.from('ops_config').select('value').eq('key', 'cron_bearer').single();
  const ok = auth === `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}` ||
             (cronBearer?.value && auth === `Bearer ${cronBearer.value}`);
  if (!ok) return json({ error: 'unauthorized' }, 401);

  let payoutId: string;
  try { payoutId = String((await req.json()).payout_id); if (!payoutId) throw 0; }
  catch { return json({ error: 'payout_id required' }, 400); }

  if ((await db.rpc('platform_flag', { p_key: 'payout_processing_enabled' })).data !== true) {
    return json({ error: 'payout processing disabled' }, 503);
  }

  const { data: p } = await db.from('payout_requests').select('*').eq('id', payoutId).single();
  if (!p) return json({ error: 'unknown payout' }, 404);
  if (p.state !== 'approved') return json({ error: `payout not approved (${p.state})` }, 409);
  if (!p.bank_code || !p.account_number) return json({ error: 'missing bank details' }, 422);

  try {
    // 1. recipient (Paystack dedupes by account; we still guard our own retries)
    const recip = await paystack('/transferrecipient', {
      method: 'POST',
      body: JSON.stringify({
        type: 'nuban',
        name: `PulsePlay payout ${p.user_id.slice(0, 8)}`,
        account_number: p.account_number,
        bank_code: p.bank_code,
        currency: 'NGN',
      }),
    });
    const recipientCode: string = recip.data.recipient_code;

    // 2. reserve -> payout_pending, record a transfer reference BEFORE initiating
    const transferRef = `pt_${payoutId}`;
    const { error: mErr } = await db.rpc('mark_payout_processing', {
      p_payout_id: payoutId, p_transfer_code: transferRef,
    });
    if (mErr) throw new Error(mErr.message);

    // 3. initiate transfer (kobo). If this throws AFTER step 2, the payout sits
    //    in 'processing' and the reconciliation job / status webhook resolves it.
    const tr = await paystack('/transfer', {
      method: 'POST',
      body: JSON.stringify({
        source: 'balance',
        amount: p.amount_kobo,
        recipient: recipientCode,
        reference: transferRef,
        reason: 'PulsePlay redemption',
      }),
    });

    return json({ ok: true, transfer_code: tr.data.transfer_code, status: tr.data.status, reference: transferRef });
  } catch (e) {
    // Do NOT auto-fail here: we may have already initiated. Let the status
    // webhook / reconcile decide. Surface for the operator.
    return json({ error: `transfer error: ${String(e)}`, note: 'check payout state + Paystack dashboard' }, 502);
  }
});
