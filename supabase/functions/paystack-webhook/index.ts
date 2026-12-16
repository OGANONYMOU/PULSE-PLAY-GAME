// Supabase Edge Function: paystack-webhook
// Verifies Paystack x-paystack-signature (HMAC-SHA512) and handles:
//   - charge.success (ngn_deposit, entry_tokens, subscription, dedicated_nuban DVA transfer)
//   - charge.failed
//   - transfer.success / transfer.failed / transfer.reversed (auto-refunds NGN wallet on failure)
//   - charge.dispute.create / charge.dispute.resolve (auto-freeze/unfreeze funds)
//   - subscription.create / subscription.disable
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.98.0';
import { getPaystackRuntimeConfig } from '../_shared/paystack-config.ts';

async function verifyPaystackSignature(secret: string, rawBody: string, headerSig: string): Promise<boolean> {
  if (!secret || !headerSig) return false;
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-512' },
    false,
    ['sign']
  );
  const mac = await crypto.subtle.sign('HMAC', key, enc.encode(rawBody));
  const expected = Array.from(new Uint8Array(mac))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  if (expected.length !== headerSig.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ headerSig.toLowerCase().charCodeAt(i);
  }
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  const paystackConfig = getPaystackRuntimeConfig();
  if ('error' in paystackConfig) {
    return new Response(JSON.stringify({ error: paystackConfig.error }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  const { secret: paystackSecret, mode: paystackMode } = paystackConfig;
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const sigHeader = req.headers.get('x-paystack-signature') ?? '';
  const rawBody = await req.text();

  const valid = await verifyPaystackSignature(paystackSecret, rawBody, sigHeader);
  if (!valid) {
    return new Response(JSON.stringify({ error: 'Invalid Paystack signature' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const payload = JSON.parse(rawBody);
  const eventType = String(payload?.event ?? '');
  const data = payload?.data ?? {};
  const reference = String(data?.reference ?? '');
  const adminClient = createClient(supabaseUrl, serviceKey);

  // 1. charge.success
  if (eventType === 'charge.success') {
    const amountKobo = Number(data?.amount ?? 0);
    const eventId = data?.id != null ? String(data.id) : null;
    const channel = String(data?.channel ?? '');
    if (data?.status !== 'success' || data?.currency !== 'NGN' || !Number.isSafeInteger(amountKobo) || amountKobo <= 0) {
      return new Response(JSON.stringify({ error: 'Invalid successful NGN charge payload' }), { status: 400 });
    }

    // Check if this is an inbound Dedicated Virtual Account (DVA) bank transfer
    if (channel === 'dedicated_nuban') {
      const custCode = String(data?.customer?.customer_code ?? '');
      const { data: dva } = await adminClient
        .from('user_virtual_accounts')
        .select('user_id, mode')
        .eq('customer_code', custCode)
        .maybeSingle();

      if (dva?.user_id && dva.mode !== paystackMode) {
        return new Response(JSON.stringify({ received: true, ignored: 'payment_mode_mismatch' }), { status: 200 });
      }
      if (dva?.user_id) {
        const dvaReference = reference || eventId;
        if (!dvaReference) {
          return new Response(JSON.stringify({ error: 'DVA charge is missing a stable payment reference' }), { status: 400 });
        }
        const { data: creditRes, error } = await adminClient.rpc('credit_ngn_wallet', {
          p_user_id: dva.user_id,
          p_amount_kobo: amountKobo,
          p_tx_type: 'dva_deposit',
          p_ref_type: 'paystack_dva',
          p_ref_id: dvaReference,
          p_description: `Bank transfer deposit via Virtual Account (${dvaReference})`,
          p_metadata: { channel, paid_at: data?.paid_at ?? null, mode: paystackMode },
        });
        if (error) return new Response(JSON.stringify({ error: error.message }), { status: 400 });
        return new Response(JSON.stringify({ received: true, settlement: creditRes }), { status: 200 });
      }
    }

    if (!reference) {
      return new Response(JSON.stringify({ received: true, ignored: 'missing_reference' }), { status: 200 });
    }

    const { data: order } = await adminClient
      .from('payment_orders')
      .select('id, user_id, purpose, amount_kobo, currency, mode, status, metadata')
      .eq('reference', reference)
      .maybeSingle();

    if (!order) {
      return new Response(JSON.stringify({ error: `Payment order not found for reference ${reference}` }), { status: 400 });
    }
    if (order.mode !== paystackMode || order.currency !== 'NGN' || amountKobo !== Number(order.amount_kobo)) {
      return new Response(JSON.stringify({ error: 'Payment mode, currency, or amount mismatch' }), { status: 400 });
    }

    if (order.purpose === 'ngn_deposit') {
      const { data: creditRes, error } = await adminClient.rpc('credit_ngn_wallet', {
        p_user_id: order.user_id,
        p_amount_kobo: amountKobo,
        p_tx_type: 'paystack_deposit',
        p_ref_type: 'payment_order',
        p_ref_id: order.id,
        p_description: `Paystack NGN Deposit (${reference})`,
        p_metadata: { channel, gateway_response: data?.gateway_response ?? null },
      });
      if (error) return new Response(JSON.stringify({ error: error.message }), { status: 400 });
      const { error: orderErr } = await adminClient
        .from('payment_orders')
        .update({ status: 'succeeded', provider_event_id: eventId, paid_at: new Date().toISOString() })
        .eq('id', order.id);
      if (orderErr) return new Response(JSON.stringify({ error: orderErr.message }), { status: 500 });
      return new Response(JSON.stringify({ received: true, settlement: creditRes }), { status: 200 });
    }

    if (order.purpose === 'subscription') {
      const planSlug = String(order.metadata?.plan_slug ?? 'vip_monthly');
      const planName = String(order.metadata?.plan_name ?? 'PulsePlay VIP');
      const nextDate = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      const { error: subscriptionErr } = await adminClient.from('user_subscriptions').upsert({
        payment_order_id: order.id,
        user_id: order.user_id,
        plan_slug: planSlug,
        plan_name: planName,
        subscription_code: String(data?.subscription_code ?? reference),
        amount_kobo: amountKobo,
        interval: 'monthly',
        status: 'active',
        next_payment_date: nextDate,
      }, { onConflict: 'payment_order_id', ignoreDuplicates: true });
      if (subscriptionErr) return new Response(JSON.stringify({ error: subscriptionErr.message }), { status: 500 });
      const { error: orderErr } = await adminClient
        .from('payment_orders')
        .update({ status: 'succeeded', provider_event_id: eventId, paid_at: new Date().toISOString() })
        .eq('id', order.id);
      if (orderErr) return new Response(JSON.stringify({ error: orderErr.message }), { status: 500 });
      return new Response(JSON.stringify({ received: true, subscription: 'active' }), { status: 200 });
    }

    // Default: entry_tokens pack
    const { data: result, error } = await adminClient.rpc('credit_paystack_order', {
      p_reference: reference,
      p_amount_kobo: amountKobo,
      p_provider_event_id: eventId,
      p_raw_meta: {
        channel: data?.channel ?? null,
        gateway_response: data?.gateway_response ?? null,
        paid_at: data?.paid_at ?? null,
      },
    });
    if (error) return new Response(JSON.stringify({ error: error.message }), { status: 400 });
    return new Response(JSON.stringify({ received: true, settlement: result }), { status: 200 });
  }

  // 2. transfer.success / transfer.failed / transfer.reversed
  if (eventType === 'transfer.success' && reference) {
    await adminClient.from('withdrawal_requests').update({ status: 'paid' }).eq('reference', reference);
    await adminClient.from('tournament_payout_queue').update({ status: 'paid' }).eq('reference', reference);
    return new Response(JSON.stringify({ received: true, transfer: 'paid' }), { status: 200 });
  }

  if ((eventType === 'transfer.failed' || eventType === 'transfer.reversed') && reference) {
    const { data: wd } = await adminClient
      .from('withdrawal_requests')
      .select('id, user_id, gross_kobo, status')
      .eq('reference', reference)
      .maybeSingle();

    if (wd && wd.status !== 'reversed' && wd.status !== 'rejected') {
      await adminClient
        .from('withdrawal_requests')
        .update({ status: 'reversed', admin_notes: `Auto-reversed via Paystack ${eventType}` })
        .eq('id', wd.id);

      await adminClient.rpc('credit_ngn_wallet', {
        p_user_id: wd.user_id,
        p_amount_kobo: wd.gross_kobo,
        p_tx_type: 'withdrawal_refund',
        p_ref_type: 'transfer_reversal',
        p_ref_id: reference,
        p_description: `Auto-refund for failed/reversed Paystack transfer ${reference}`,
      });
    }
    return new Response(JSON.stringify({ received: true, transfer: 'reversed_and_refunded' }), { status: 200 });
  }

  // 3. charge.dispute.create / charge.dispute.resolve (Auto-Freeze)
  if (eventType === 'charge.dispute.create') {
    const disputeId = String(data?.id ?? crypto.randomUUID());
    const txRef = String(data?.transaction?.reference ?? reference);
    const amountKobo = Number(data?.amount ?? 0);
    const { data: order } = await adminClient
      .from('payment_orders')
      .select('id, user_id')
      .eq('reference', txRef)
      .maybeSingle();

    await adminClient.from('payment_disputes').upsert({
      payment_order_id: order?.id ?? null,
      user_id: order?.user_id ?? null,
      dispute_id: disputeId,
      reference: txRef,
      amount_kobo: amountKobo,
      frozen_kobo: amountKobo,
      status: 'open',
      reason: String(data?.category ?? 'chargeback'),
    }, { onConflict: 'dispute_id' });

    return new Response(JSON.stringify({ received: true, dispute: 'recorded_and_frozen' }), { status: 200 });
  }

  if (eventType === 'charge.dispute.resolve') {
    const disputeId = String(data?.id ?? '');
    if (disputeId) {
      await adminClient
        .from('payment_disputes')
        .update({ status: 'resolved', resolved_at: new Date().toISOString() })
        .eq('dispute_id', disputeId);
    }
    return new Response(JSON.stringify({ received: true, dispute: 'resolved' }), { status: 200 });
  }

  // Identity check result (see submit_kyc)
  if (eventType === 'customeridentification.success' || eventType === 'customeridentification.failed') {
    const verified = eventType === 'customeridentification.success';
    const customerCode = String(data?.customer_code ?? '');
    if (customerCode) {
      const { error } = await adminClient
        .from('user_kyc_verifications')
        .update({
          status: verified ? 'verified' : 'rejected',
          verified_at: verified ? new Date().toISOString() : null,
          admin_notes: verified ? null : String(data?.reason ?? ''),
        })
        .eq('provider_ref', customerCode)
        .eq('status', 'pending');
      // Another account verified this BVN first.
      if (error?.code === '23505') {
        await adminClient.from('user_kyc_verifications').update({ status: 'rejected', admin_notes: 'BVN already used' })
          .eq('provider_ref', customerCode).eq('status', 'pending');
      } else if (error) return new Response(JSON.stringify({ error: error.message }), { status: 500 });
    }
    return new Response(JSON.stringify({ received: true, kyc: verified ? 'verified' : 'rejected' }), { status: 200 });
  }

  // 4. charge.failed
  if (eventType === 'charge.failed' && reference) {
    await adminClient
      .from('payment_orders')
      .update({ status: 'failed' })
      .eq('reference', reference)
      .eq('status', 'pending');
  }

  return new Response(JSON.stringify({ received: true, event: eventType }), { status: 200 });
});
