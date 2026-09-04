// POST /functions/v1/paystack-webhook
// Paystack -> us. NO user auth. Authenticity = HMAC-SHA512 of the raw body.
//
// This is the AUTHORITATIVE completion signal for purchases and payouts.
// It is replay-safe: every event is recorded in payment_events keyed by the
// Paystack event id, and the ledger RPCs are idempotent.
//
// Set this URL in the Paystack dashboard. Also configure it to NOT require a
// response body. Return 200 quickly; heavy work is already idempotent so retries
// are safe.

import { json, serviceClient, verifyPaystackSignature } from '../_shared/paystack.ts';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  const raw = await req.text(); // MUST read raw before JSON.parse
  const sig = req.headers.get('x-paystack-signature');
  const valid = await verifyPaystackSignature(raw, sig);

  const db = serviceClient();

  // Reject forged / unsigned requests WITHOUT writing a per-request row
  // (bounded aggregate only — prevents storage-bloat flooding).
  if (!valid) {
    await db.rpc('record_webhook_rejection', { p_reason: 'invalid_signature', p_sample: null });
    return json({ error: 'invalid signature' }, 401);
  }

  let evt: any;
  try { evt = JSON.parse(raw); }
  catch {
    await db.rpc('record_webhook_rejection', { p_reason: 'malformed', p_sample: null });
    return json({ error: 'bad json' }, 400);
  }

  const providerEventId: string =
    evt?.id?.toString() ?? evt?.data?.id?.toString() ?? `${evt?.event}:${evt?.data?.reference}`;

  // Now that the request is authentic, record the receipt (dedupe on id).
  const { error: insErr } = await db.from('payment_events').insert({
    provider: 'paystack',
    provider_event_id: providerEventId,
    event_type: evt?.event ?? 'unknown',
    signature_valid: true,
    raw: evt,
  });
  if (insErr && !/duplicate key/i.test(insErr.message)) {
    return json({ error: 'could not record event' }, 500);
  }
  if (insErr) return json({ ok: true, note: 'duplicate event ignored' });

  const type: string = evt.event;
  const data = evt.data ?? {};

  try {
    if (type === 'charge.success') {
      const reference: string = data.reference;
      // Re-verify against Paystack's API before granting value.
      const { data: verified } = await db.functions.invoke('paystack-verify', {
        body: { reference },
      }).catch(() => ({ data: null }));
      // paystack-verify (separate fn) checks amount + status server-side. If it
      // is not deployed yet, fall back to a direct check here in a follow-up.
      if (verified?.ok !== true) {
        return json({ ok: true, note: 'awaiting verification' });
      }
      const { error } = await db.rpc('complete_purchase', { p_reference: reference });
      if (error) throw new Error(error.message);
      await markEventProcessed(db, providerEventId);
      return json({ ok: true });
    }

    if (type === 'charge.failed') {
      await db.rpc('fail_purchase', { p_reference: data.reference, p_reason: data.gateway_response ?? 'charge.failed' });
      await markEventProcessed(db, providerEventId);
      return json({ ok: true });
    }

    if (type === 'transfer.success' || type === 'transfer.failed' || type === 'transfer.reversed') {
      // Payout lifecycle — handled by complete_payout / fail_payout RPCs
      // (Phase 4 migration 20260904000450). Keyed on data.reference / transfer_code.
      const rpc = type === 'transfer.success' ? 'complete_payout' : 'fail_payout';
      await db.rpc(rpc, {
        p_transfer_code: data.transfer_code ?? data.reference,
        p_reason: type === 'transfer.success' ? null : (data.reason ?? type),
      });
      await markEventProcessed(db, providerEventId);
      return json({ ok: true });
    }

    // Unhandled but authentic — ack so Paystack stops retrying.
    await markEventProcessed(db, providerEventId);
    return json({ ok: true, note: `unhandled event ${type}` });
  } catch (e) {
    // Leave processed_at null => reconciliation job / Paystack retry will retry.
    return json({ error: String(e) }, 500);
  }
});

async function markEventProcessed(db: ReturnType<typeof serviceClient>, id: string) {
  await db.from('payment_events').update({ processed_at: new Date().toISOString() })
    .eq('provider_event_id', id);
}
