// POST /functions/v1/paystack-purchase-init
// Body: { amount_kobo: number }
// Auth: user JWT required.
//
// Creates a pending purchase (server computes PP), posts the purchase_pending
// ledger txn, then asks Paystack to initialize the transaction and returns the
// authorization_url. The browser NEVER receives a secret key and the completion
// signal is the webhook, not this response.

import { callerUserId, json, paystack, serviceClient } from '../_shared/paystack.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return json({}, 204);
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  const uid = await callerUserId(req);
  if (!uid) return json({ error: 'unauthorized' }, 401);

  let amountKobo: number;
  try {
    const body = await req.json();
    amountKobo = Number(body?.amount_kobo);
    if (!Number.isFinite(amountKobo) || amountKobo <= 0) throw new Error('bad amount');
  } catch {
    return json({ error: 'amount_kobo (positive integer) required' }, 400);
  }

  const db = serviceClient();

  // Master + specific kill switch (defence in depth — the RPC checks too).
  const { data: enabled } = await db.rpc('platform_flag', { p_key: 'pp_purchase_enabled' });
  if (enabled !== true) return json({ error: 'purchases are temporarily unavailable' }, 503);

  const reference = `pp_${uid.slice(0, 8)}_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;

  // 1. Reserve intent server-side (pending ledger txn + payments row).
  const { data: payment, error: rpcErr } = await db.rpc('create_pending_purchase', {
    p_user_id: uid,
    p_amount_kobo: Math.floor(amountKobo),
    p_reference: reference,
  });
  if (rpcErr) return json({ error: rpcErr.message }, 400);

  // 2. Look up the user's email for the Paystack customer.
  const { data: profile } = await db.from('profiles').select('email').eq('id', uid).single();

  // 3. Initialize with Paystack.
  try {
    const init = await paystack('/transaction/initialize', {
      method: 'POST',
      body: JSON.stringify({
        email: profile?.email,
        amount: Math.floor(amountKobo), // kobo
        reference,
        currency: 'NGN',
        callback_url: `${Deno.env.get('APP_ORIGIN') ?? ''}/wallet?ref=${reference}`,
        metadata: { user_id: uid, pp_amount: payment.pp_amount, purpose: 'pp_purchase' },
      }),
    });
    return json({
      reference,
      pp_amount: payment.pp_amount,
      authorization_url: init.data.authorization_url,
      access_code: init.data.access_code,
    });
  } catch (e) {
    // Roll the pending hold back so we don't leak reserved value.
    await db.rpc('fail_purchase', { p_reference: reference, p_reason: `init failed: ${String(e)}` });
    return json({ error: 'could not start payment' }, 502);
  }
});
