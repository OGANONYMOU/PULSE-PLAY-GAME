// Supabase Edge Function: paystack-initialize
// Supports:
//   - purpose: 'ngn_deposit'  (custom NGN amount >= ₦100 -> credits ngn_wallet_ledger)
//   - purpose: 'entry_tokens' (server-authoritative packs -> credits pulsepoints_ledger entry_tokens)
//   - purpose: 'subscription' (vip_monthly / organizer_pro_monthly -> activates user_subscriptions)
//   - optional organizer_subaccount_code for Paystack Split Payments
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.98.0';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const TOKEN_PACKS: Record<string, { amountKobo: number; tokens: number; label: string }> = {
  pack_500:  { amountKobo: 50_000,  tokens: 500,  label: '500 Entry Tokens (₦500)' },
  pack_1000: { amountKobo: 100_000, tokens: 1000, label: '1,000 Entry Tokens (₦1,000)' },
  pack_2500: { amountKobo: 250_000, tokens: 2500, label: '2,500 Entry Tokens (₦2,500)' },
  pack_5000: { amountKobo: 500_000, tokens: 5000, label: '5,000 Entry Tokens (₦5,000)' },
};

const SUBSCRIPTION_PLANS: Record<string, { amountKobo: number; name: string; interval: string }> = {
  vip_monthly:           { amountKobo: 250_000,  name: 'PulsePlay VIP (Monthly)',           interval: 'monthly' },
  organizer_pro_monthly: { amountKobo: 1_000_000, name: 'PulsePlay Organizer Pro (Monthly)', interval: 'monthly' },
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const paystackSecret = Deno.env.get('PAYSTACK_SECRET_KEY') ?? '';
  const paystackMode = (Deno.env.get('PAYSTACK_MODE') ?? 'test').toLowerCase();
  const isTestMode = paystackMode !== 'live';
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

  if (!paystackSecret) {
    return json({ error: 'Paystack is not configured on this environment yet (missing PAYSTACK_SECRET_KEY).' }, 503);
  }
  if (isTestMode && !paystackSecret.startsWith('sk_test_')) {
    return json({ error: 'Sandbox safety guard: PAYSTACK_SECRET_KEY must be an sk_test_ key while PAYSTACK_MODE=test.' }, 500);
  }

  const authHeader = req.headers.get('Authorization') ?? '';
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: { user }, error: authErr } = await userClient.auth.getUser();
  if (authErr || !user || !user.email) {
    return json({ error: 'Authentication required' }, 401);
  }

  const adminClient = createClient(supabaseUrl, serviceKey);
  const { data: prof } = await adminClient
    .from('profiles')
    .select('is_banned')
    .eq('id', user.id)
    .maybeSingle();

  if (prof?.is_banned) {
    return json({ error: 'Banned accounts cannot make payments' }, 403);
  }

  const body = await req.json().catch(() => ({}));
  const purpose = String(body.purpose ?? 'entry_tokens');

  let amountKobo = 0;
  let tokensCredited = 0;
  let label = '';
  const meta: Record<string, unknown> = { purpose };

  if (purpose === 'entry_tokens') {
    const packId = String(body.pack_id ?? '');
    const pack = TOKEN_PACKS[packId];
    if (!pack) return json({ error: 'Invalid token pack selected' }, 400);
    amountKobo = pack.amountKobo;
    tokensCredited = pack.tokens;
    label = pack.label;
    meta.pack_id = packId;
    meta.label = label;
  } else if (purpose === 'ngn_deposit') {
    const ngnAmount = Math.round(Number(body.amount_ngn ?? 0));
    if (!Number.isFinite(ngnAmount) || ngnAmount < 100 || ngnAmount > 5_000_000) {
      return json({ error: 'NGN deposit amount must be between ₦100 and ₦5,000,000' }, 400);
    }
    amountKobo = ngnAmount * 100;
    tokensCredited = 1; // payment_orders.tokens_credited > 0 check constraint; not used for ngn_deposit
    label = `NGN Wallet Deposit (₦${ngnAmount.toLocaleString()})`;
    meta.label = label;
    meta.amount_ngn = ngnAmount;
  } else if (purpose === 'subscription') {
    const planSlug = String(body.plan_slug ?? '');
    const plan = SUBSCRIPTION_PLANS[planSlug];
    if (!plan) return json({ error: 'Invalid subscription plan' }, 400);
    amountKobo = plan.amountKobo;
    tokensCredited = 1;
    label = plan.name;
    meta.plan_slug = planSlug;
    meta.plan_name = plan.name;
    meta.interval = plan.interval;
  } else {
    return json({ error: 'Unsupported payment purpose' }, 400);
  }

  const reference = `PP-${paystackMode.toUpperCase()}-${crypto.randomUUID().replace(/-/g, '').slice(0, 16).toUpperCase()}`;
  const rawReturnUrl = typeof body.callback_url === 'string' ? body.callback_url : '';
  const returnUrl =
    rawReturnUrl.startsWith('https://') ||
    (isTestMode && (rawReturnUrl.startsWith('http://localhost:') || rawReturnUrl.startsWith('http://127.0.0.1:')))
      ? rawReturnUrl
      : `${Deno.env.get('SITE_URL') ?? (isTestMode ? 'http://localhost:5173' : 'https://pulseplay.gg')}/wallet`;
  const callbackUrl = `${supabaseUrl.replace(/\/$/, '')}/functions/v1/paystack-callback`;
  meta.return_url = returnUrl;

  const { error: insertErr } = await adminClient.from('payment_orders').insert({
    user_id: user.id,
    provider: 'paystack',
    mode: isTestMode ? 'test' : 'live',
    purpose,
    reference,
    amount_kobo: amountKobo,
    currency: 'NGN',
    tokens_credited: tokensCredited,
    status: 'pending',
    metadata: meta,
  });

  if (insertErr) {
    return json({ error: `Could not create payment order: ${insertErr.message}` }, 500);
  }

  const psPayload: Record<string, unknown> = {
    email: user.email,
    amount: amountKobo,
    currency: 'NGN',
    reference,
    callback_url: callbackUrl,
    metadata: {
      user_id: user.id,
      purpose,
      mode: paystackMode,
      ...meta,
    },
  };

  if (typeof body.subaccount_code === 'string' && body.subaccount_code.startsWith('ACCT_')) {
    psPayload.subaccount = body.subaccount_code;
  }

  const psRes = await fetch('https://api.paystack.co/transaction/initialize', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${paystackSecret}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(psPayload),
  });

  const psJson = await psRes.json().catch(() => ({}));
  if (!psRes.ok || !psJson?.status || !psJson?.data?.authorization_url) {
    await adminClient.from('payment_orders').update({ status: 'failed' }).eq('reference', reference);
    return json({ error: psJson?.message ?? 'Paystack initialization failed' }, 502);
  }

  await adminClient
    .from('payment_orders')
    .update({ authorization_url: psJson.data.authorization_url })
    .eq('reference', reference);

  return json({
    reference,
    purpose,
    authorization_url: psJson.data.authorization_url,
    access_code: psJson.data.access_code,
    mode: isTestMode ? 'test' : 'live',
  });
});
