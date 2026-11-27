// Supabase Edge Function: paystack-callback
// Browser redirect target after Paystack checkout:
//   https://vtvxbqxvbfbsnccraewq.supabase.co/functions/v1/paystack-callback
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.98.0';

function isSafeReturnUrl(url: string, isTestMode: boolean): boolean {
  if (url.startsWith('https://')) return true;
  if (isTestMode && (url.startsWith('http://localhost:') || url.startsWith('http://127.0.0.1:'))) {
    return true;
  }
  return false;
}

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const reference = url.searchParams.get('reference') ?? url.searchParams.get('trxref') ?? '';
  const paystackSecret = Deno.env.get('PAYSTACK_SECRET_KEY') ?? '';
  const paystackMode = (Deno.env.get('PAYSTACK_MODE') ?? 'test').toLowerCase();
  const isTestMode = paystackMode !== 'live';
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const defaultSiteUrl = Deno.env.get('SITE_URL') ?? (isTestMode ? 'http://localhost:5173' : 'https://pulseplay.gg');

  let returnBase = `${defaultSiteUrl.replace(/\/$/, '')}/wallet`;
  let status = 'pending';

  if (reference && supabaseUrl && serviceKey) {
    const adminClient = createClient(supabaseUrl, serviceKey);

    const { data: order } = await adminClient
      .from('payment_orders')
      .select('id, user_id, purpose, amount_kobo, metadata, status')
      .eq('reference', reference)
      .maybeSingle();

    const storedReturnUrl = typeof order?.metadata?.return_url === 'string' ? order.metadata.return_url : '';
    if (storedReturnUrl && isSafeReturnUrl(storedReturnUrl, isTestMode)) {
      returnBase = storedReturnUrl;
    }

    if (order?.status === 'succeeded') {
      status = 'success';
    } else if (order && paystackSecret) {
      try {
        const verifyRes = await fetch(
          `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
          { headers: { Authorization: `Bearer ${paystackSecret}` } }
        );
        const verifyJson = await verifyRes.json().catch(() => ({}));
        const txData = verifyJson?.data;

        if (verifyRes.ok && verifyJson?.status && txData?.status === 'success') {
          const amountKobo = Number(txData?.amount ?? 0);
          const eventId = txData?.id != null ? String(txData.id) : null;

          if (order.purpose === 'ngn_deposit' && amountKobo === Number(order.amount_kobo)) {
            await adminClient
              .from('payment_orders')
              .update({ status: 'succeeded', provider_event_id: eventId, paid_at: new Date().toISOString() })
              .eq('id', order.id);
            const { error } = await adminClient.rpc('credit_ngn_wallet', {
              p_user_id: order.user_id,
              p_amount_kobo: amountKobo,
              p_tx_type: 'paystack_deposit',
              p_ref_type: 'payment_order',
              p_ref_id: order.id,
              p_description: `Paystack NGN Deposit (${reference})`,
              p_metadata: { source: 'paystack-callback' },
            });
            status = error ? 'error' : 'success';
          } else if (order.purpose === 'subscription') {
            await adminClient
              .from('payment_orders')
              .update({ status: 'succeeded', provider_event_id: eventId, paid_at: new Date().toISOString() })
              .eq('id', order.id);
            await adminClient.from('user_subscriptions').insert({
              user_id: order.user_id,
              plan_slug: String(order.metadata?.plan_slug ?? 'vip_monthly'),
              plan_name: String(order.metadata?.plan_name ?? 'PulsePlay VIP'),
              subscription_code: reference,
              amount_kobo: amountKobo,
              interval: 'monthly',
              status: 'active',
              next_payment_date: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
            });
            status = 'success';
          } else {
            const { error: creditErr } = await adminClient.rpc('credit_paystack_order', {
              p_reference: reference,
              p_amount_kobo: amountKobo,
              p_provider_event_id: eventId,
              p_raw_meta: { source: 'paystack-callback', channel: txData?.channel ?? null },
            });
            status = creditErr ? 'error' : 'success';
          }
        } else if (txData?.status === 'failed' || txData?.status === 'abandoned') {
          status = txData.status;
        }
      } catch {
        status = 'pending';
      }
    }
  }

  const redirectTarget = new URL(returnBase);
  if (reference) redirectTarget.searchParams.set('paystack_ref', reference);
  redirectTarget.searchParams.set('paystack_status', status);

  return new Response(null, {
    status: 302,
    headers: { Location: redirectTarget.toString() },
  });
});
