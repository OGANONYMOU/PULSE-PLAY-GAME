// Supabase Edge Function: paystack-finance
// Unified Paystack API router for:
//   - list_banks: Nigerian banks from Paystack GET /bank?country=nigeria
//   - resolve_bank: Verify account via /bank/resolve + create /transferrecipient + save user_bank_accounts
//   - create_dva: Create Paystack Customer + Dedicated Virtual Account 
//   - submit_kyc: Submit BVN/NIN Customer Identification (stays pending until admin review)
//   - approve_withdrawal (ADMIN/SUPER_ADMIN): Execute Paystack Transfer API for approved withdrawal
//   - approve_winner_payout_bank (ADMIN/SUPER_ADMIN): Execute Paystack Transfer API for tournament winner
//   - refund_order (ADMIN/SUPER_ADMIN): Call Paystack POST /refund
//   - create_subaccount (ADMIN/SUPER_ADMIN): Create Organizer Split Payment Subaccount via POST /subaccount
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.98.0';
import { getPaystackRuntimeConfig } from '../_shared/paystack-config.ts';
import { orderOutcome } from '../_shared/order-status.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

async function psFetch(secret: string, path: string, method = 'GET', payload?: unknown) {
  const res = await fetch(`https://api.paystack.co${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/json',
    },
    body: payload !== undefined ? JSON.stringify(payload) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const paystackConfig = getPaystackRuntimeConfig();
  if ('error' in paystackConfig) return json({ error: paystackConfig.error }, 503);
  const { secret: paystackSecret, mode: paystackMode } = paystackConfig;
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

  const authHeader = req.headers.get('Authorization') ?? '';
  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: { user }, error: authErr } = await userClient.auth.getUser();
  if (authErr || !user) return json({ error: 'Authentication required' }, 401);

  const adminClient = createClient(supabaseUrl, serviceKey);
  const { data: prof } = await adminClient
    .from('profiles')
    .select('role, username, is_banned')
    .eq('id', user.id)
    .maybeSingle();

  if (prof?.is_banned) return json({ error: 'Banned account' }, 403);
  const isAdmin = prof?.role === 'ADMIN' || prof?.role === 'SUPER_ADMIN';

  const body = await req.json().catch(() => ({}));
  const action = String(body.action ?? '');

  if (action === 'get_mode') return json({ mode: paystackMode });

  // VERIFY the caller's pending payments with Paystack, so they don't depend on the webhook arriving.
  // A success is replayed, signed, through paystack-webhook: one idempotent settlement path.
  if (action === 'verify_pending') {
    const { data: pending } = await adminClient
      .from('payment_orders')
      .select('id, reference, created_at')
      .eq('user_id', user.id)
      .eq('mode', paystackMode)
      .eq('status', 'pending')
      .order('created_at', { ascending: false })
      .limit(5);

    const results = await Promise.all((pending ?? []).map(async (order) => {
      const r = await psFetch(paystackSecret, `/transaction/verify/${encodeURIComponent(order.reference)}`);
      const outcome = r.ok
        ? orderOutcome(String(r.data?.data?.status ?? ''), Date.now() - Date.parse(order.created_at))
        : 'pending';

      if (outcome === 'succeeded') {
        const raw = JSON.stringify({ event: 'charge.success', data: r.data.data });
        const key = await crypto.subtle.importKey(
          'raw', new TextEncoder().encode(paystackSecret), { name: 'HMAC', hash: 'SHA-512' }, false, ['sign'],
        );
        const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw));
        const signature = Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, '0')).join('');
        const settled = await fetch(`${supabaseUrl}/functions/v1/paystack-webhook`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-paystack-signature': signature },
          body: raw,
        });
        if (!settled.ok) {
          console.error('verify_pending settlement failed:', order.reference, settled.status, await settled.text());
          return { reference: order.reference, status: 'pending' };
        }
      } else if (outcome !== 'pending') {
        await adminClient.from('payment_orders').update({ status: outcome }).eq('id', order.id).eq('status', 'pending');
      }
      return { reference: order.reference, status: outcome };
    }));

    return json({ results });
  }

  // 1. LIST BANKS
  if (action === 'list_banks') {
    const r = await psFetch(paystackSecret, '/bank?country=nigeria&perPage=100');
    if (r.ok && Array.isArray(r.data?.data)) {
      const banks = r.data.data.map((b: { name: string; code: string }) => ({ name: b.name, code: b.code }));
      return json({ banks, mode: paystackMode });
    }
    // Fallback list of major Nigerian banks
    return json({
      mode: paystackMode,
      banks: [
        { name: 'Access Bank', code: '044' },
        { name: 'GTBank', code: '058' },
        { name: 'First Bank of Nigeria', code: '011' },
        { name: 'United Bank for Africa (UBA)', code: '033' },
        { name: 'Zenith Bank', code: '057' },
        { name: 'Kuda Bank', code: '50211' },
        { name: 'OPay', code: '999992' },
        { name: 'PalmPay', code: '999991' },
        { name: 'Wema Bank', code: '035' },
      ],
    });
  }

  // 2. RESOLVE & SAVE BANK ACCOUNT (+ Paystack Transfer Recipient)
  if (action === 'resolve_bank') {
    const bankCode = String(body.bank_code ?? '').trim();
    const bankName = String(body.bank_name ?? 'Nigerian Bank').trim();
    const accountNumber = String(body.account_number ?? '').replace(/\D/g, '');
    if (!bankCode || accountNumber.length !== 10) {
      return json({ error: 'Enter a valid 10-digit Nigerian account number and bank' }, 400);
    }

    let accountName = '';
    let recipientCode = '';

    const resolved = await psFetch(
      paystackSecret,
      `/bank/resolve?account_number=${encodeURIComponent(accountNumber)}&bank_code=${encodeURIComponent(bankCode)}`
    );
    if (resolved.ok && resolved.data?.status && resolved.data?.data?.account_name) {
      accountName = resolved.data.data.account_name;
    } else {
      return json({ error: resolved.data?.message ?? 'Could not verify bank account' }, 400);
    }

    const recip = await psFetch(paystackSecret, '/transferrecipient', 'POST', {
      type: 'nuban',
      name: accountName,
      account_number: accountNumber,
      bank_code: bankCode,
      currency: 'NGN',
    });
    if (recip.ok && recip.data?.data?.recipient_code) {
      recipientCode = recip.data.data.recipient_code;
    } else {
      return json({ error: recip.data?.message ?? 'Could not register Paystack transfer recipient' }, 400);
    }

    const { data: saved, error: saveErr } = await adminClient
      .from('user_bank_accounts')
      .upsert({
        user_id: user.id,
        bank_code: bankCode,
        bank_name: bankName,
        account_number: accountNumber,
        account_name: accountName,
        recipient_code: recipientCode,
        is_default: true,
        verified_at: new Date().toISOString(),
      }, { onConflict: 'user_id,bank_code,account_number' })
      .select()
      .single();

    if (saveErr) return json({ error: saveErr.message }, 500);
    // The newest saved account is the preferred one.
    await adminClient.from('user_bank_accounts').update({ is_default: false }).eq('user_id', user.id).neq('id', saved.id);
    return json({ bank_account: saved, mode: paystackMode });
  }

  if (action === 'set_default_bank') {
    const id = String(body.bank_account_id ?? '');
    const { data: chosen } = await adminClient
      .from('user_bank_accounts').update({ is_default: true })
      .eq('id', id).eq('user_id', user.id).select('id').maybeSingle();
    if (!chosen) return json({ error: 'Bank account not found' }, 404);
    await adminClient.from('user_bank_accounts').update({ is_default: false }).eq('user_id', user.id).neq('id', id);
    return json({ ok: true });
  }

  // 3. CREATE DEDICATED VIRTUAL ACCOUNT (DVA)
  if (action === 'create_dva') {
    const { data: existing } = await adminClient
      .from('user_virtual_accounts')
      .select('*')
      .eq('user_id', user.id)
      .maybeSingle();
    if (existing?.mode === paystackMode && existing.status === 'active') {
      return json({ virtual_account: existing, already_exists: true, mode: paystackMode });
    }

    let customerCode = '';
    const fullName = String(prof?.username || 'PulsePlay Player');
    const [firstName, ...rest] = fullName.split(' ');
    const lastName = rest.join(' ') || 'Gamer';

    const cust = await psFetch(paystackSecret, '/customer', 'POST', {
      email: user.email,
      first_name: firstName,
      last_name: lastName,
    });
    if (cust.ok && cust.data?.data?.customer_code) {
      customerCode = cust.data.data.customer_code;
    }
    let reason = customerCode ? '' : String(cust.data?.message ?? '');

    let bankName = 'Wema Bank';
    let accountNumber = '';
    let accountName = `PULSEPLAY/${(prof?.username || 'PLAYER').toUpperCase()}`;
    let dvaId = '';

    if (customerCode) {
      const dvaRes = await psFetch(paystackSecret, '/dedicated_account', 'POST', {
        customer: customerCode,
        preferred_bank: 'wema-bank',
      });
      if (dvaRes.ok && dvaRes.data?.data?.account_number) {
        bankName = dvaRes.data.data.bank?.name ?? bankName;
        accountNumber = dvaRes.data.data.account_number;
        accountName = dvaRes.data.data.account_name ?? accountName;
        dvaId = String(dvaRes.data.data.id ?? '');
      } else {
        reason = String(dvaRes.data?.message ?? '');
      }
    }

    if (!accountNumber) {
      console.error('create_dva failed:', reason);
      return json({ error: reason || 'Bank transfer accounts are not available yet.' }, 502);
    }

    const { data: created, error: insErr } = await adminClient
      .from('user_virtual_accounts')
      .upsert({
        user_id: user.id,
        customer_code: customerCode,
        bank_name: bankName,
        account_number: accountNumber,
        account_name: accountName,
        dva_id: dvaId,
        mode: paystackMode,
        status: 'active',
      }, { onConflict: 'user_id' })
      .select()
      .single();

    if (insErr) return json({ error: insErr.message }, 500);
    return json({ virtual_account: created, mode: paystackMode });
  }

  // 5. SUBMIT KYC: BVN and names only; no bank account. Paystack answers by webhook
  // (customeridentification.success / .failed). Never self-verified.
  if (action === 'submit_kyc') {
    const bvn = String(body.id_number ?? '').replace(/\D/g, '');
    const first = String(body.first_name ?? '').trim();
    const middle = String(body.middle_name ?? '').trim();
    const last = String(body.last_name ?? '').trim();
    if (bvn.length !== 11 || !first || !last) {
      return json({ error: 'Enter your first name, last name and 11-digit BVN' }, 400);
    }

    const { data: current } = await adminClient
      .from('user_kyc_verifications').select('*').eq('user_id', user.id).maybeSingle();
    if (current?.status === 'verified') return json({ kyc: current });
    // One attempt a minute (two while a check is in flight): no stale results, no BVN guessing.
    const age = current ? Date.now() - Date.parse(current.created_at) : Infinity;
    if (age < (current?.status === 'pending' ? 120_000 : 60_000)) {
      return json({ error: 'Please wait a minute before trying again' }, 429);
    }

    // ponytail: keyed with the service-role key; rotating it forgets old fingerprints.
    const hmacKey = await crypto.subtle.importKey('raw', new TextEncoder().encode(serviceKey), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const bvnHash = Array.from(new Uint8Array(await crypto.subtle.sign('HMAC', hmacKey, new TextEncoder().encode(bvn))), (b) => b.toString(16).padStart(2, '0')).join('');
    const { data: taken } = await adminClient
      .from('user_kyc_verifications').select('id').eq('bvn_hash', bvnHash).eq('status', 'verified').neq('user_id', user.id).limit(1).maybeSingle();
    if (taken) {
      // Same answer as any failed check, so this can't be used to find out whose BVN is registered.
      await adminClient.from('user_kyc_verifications').upsert({
        user_id: user.id, id_type: 'bvn', id_last4: bvn.slice(-4), full_name: [first, middle, last].filter(Boolean).join(' '),
        status: 'rejected', admin_notes: 'BVN already used', created_at: new Date().toISOString(),
      }, { onConflict: 'user_id' });
      return json({ error: 'We could not verify those details' }, 400);
    }

    const names = { first_name: first, last_name: last, ...(middle ? { middle_name: middle } : {}) };
    const cust = await psFetch(paystackSecret, '/customer', 'POST', { email: user.email, ...names });
    const customerCode = String(cust.data?.data?.customer_code ?? '');
    if (!customerCode) return json({ error: 'Verification is unavailable right now. Please try again.' }, 502);

    const { data: kyc, error } = await adminClient
      .from('user_kyc_verifications')
      .upsert({
        user_id: user.id,
        id_type: 'bvn',
        id_last4: bvn.slice(-4),
        full_name: [first, middle, last].filter(Boolean).join(' '),
        status: 'pending',
        provider_ref: customerCode,
        bvn_hash: bvnHash,
        admin_notes: null,
        verified_at: null,
        created_at: new Date().toISOString(),
      }, { onConflict: 'user_id' })
      .select()
      .single();
    if (error) return json({ error: error.message }, 500);

    const check = await psFetch(paystackSecret, `/customer/${encodeURIComponent(customerCode)}/identification`, 'POST', {
      country: 'NG', type: 'bvn', value: bvn, ...names,
    });
    if (!check.ok) {
      console.error('submit_kyc refused:', check.status, check.data?.message);
      await adminClient.from('user_kyc_verifications').update({ status: 'rejected' }).eq('id', kyc.id);
      return json({ error: check.data?.message ?? 'Could not start verification' }, 400);
    }
    return json({ kyc });
  }

  // 6. ADMIN: APPROVE WITHDRAWAL -> PAYSTACK TRANSFER API
  if (action === 'approve_withdrawal') {
    if (!isAdmin) return json({ error: 'Admin role required' }, 403);
    const requestId = String(body.request_id ?? '');
    const notes = String(body.notes ?? 'Approved by admin');

    const { data: wd } = await adminClient
      .from('withdrawal_requests')
      .select('*, user_bank_accounts(recipient_code, bank_name, account_number, account_name)')
      .eq('id', requestId)
      .maybeSingle();

    if (!wd) return json({ error: 'Withdrawal request not found' }, 404);
    if (wd.status !== 'pending_approval') return json({ error: `Already processed (${wd.status})` }, 400);

    const recipientCode = wd.user_bank_accounts?.recipient_code;
    if (!recipientCode) return json({ error: 'Missing Paystack transfer recipient code' }, 400);
    // Claim the row first, so a second approval or a reject can't also pay this money out.
    const { data: claimed } = await adminClient
      .from('withdrawal_requests').update({ status: 'processing' })
      .eq('id', wd.id).eq('status', 'pending_approval').select('id').maybeSingle();
    if (!claimed) return json({ error: 'Already processed' }, 409);
    // Release only when Paystack definitely refused. A timeout or 5xx stays 'processing' for the webhook.
    const release = async (status: number) => {
      if (status >= 400 && status < 500) {
        await adminClient.from('withdrawal_requests').update({ status: 'pending_approval' }).eq('id', wd.id).eq('status', 'processing');
      }
    };
    let transferCode = '';
    let finalStatus = 'processing';

    const tr = await psFetch(paystackSecret, '/transfer', 'POST', {
      source: 'balance',
      amount: wd.net_kobo,
      recipient: recipientCode,
      reason: `PulsePlay Withdrawal ${wd.reference}`,
      reference: wd.reference,
    });
    if (tr.ok && tr.data?.data?.transfer_code) {
      transferCode = tr.data.data.transfer_code;
      finalStatus = tr.data.data.status === 'success' ? 'paid' : 'processing';
    } else {
      await release(tr.status);
      return json({ error: tr.data?.message ?? 'Paystack transfer initiation failed' }, 502);
    }

    const { data: updated, error } = await adminClient
      .from('withdrawal_requests')
      .update({
        status: finalStatus,
        transfer_code: transferCode,
        reviewed_by: user.id,
        reviewed_at: new Date().toISOString(),
        admin_notes: notes,
      })
      .eq('id', wd.id)
      .select()
      .single();

    if (error) return json({ error: error.message }, 500);
    return json({ withdrawal: updated });
  }

  // 7. ADMIN: APPROVE TOURNAMENT WINNER PAYOUT DIRECT TO BANK VIA PAYSTACK TRANSFER
  if (action === 'approve_winner_payout_bank') {
    if (!isAdmin) return json({ error: 'Admin role required' }, 403);
    const payoutId = String(body.payout_id ?? '');
    const notes = String(body.notes ?? 'Winner payout approved to bank');

    const { data: row } = await adminClient
      .from('tournament_payout_queue')
      .select('*')
      .eq('id', payoutId)
      .maybeSingle();

    if (!row) return json({ error: 'Payout not found' }, 404);
    if (row.status !== 'pending_approval') return json({ error: `Already decided (${row.status})` }, 400);

    const { data: bank } = await adminClient
      .from('user_bank_accounts')
      .select('*')
      .eq('user_id', row.winner_user_id)
      .order('is_default', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!bank) return json({ error: 'Winner has no verified bank account — approve to NGN Wallet instead.' }, 400);

    if (!bank.recipient_code) return json({ error: 'Winner bank account has no Paystack recipient' }, 400);
    // Claim the row first, so a second approval or a reject can't also pay this money out.
    const { data: claimed } = await adminClient
      .from('tournament_payout_queue').update({ status: 'processing' })
      .eq('id', row.id).eq('status', 'pending_approval').select('id').maybeSingle();
    if (!claimed) return json({ error: 'Already processed' }, 409);
    // Release only when Paystack definitely refused. A timeout or 5xx stays 'processing' for the webhook.
    const release = async (status: number) => {
      if (status >= 400 && status < 500) {
        await adminClient.from('tournament_payout_queue').update({ status: 'pending_approval' }).eq('id', row.id).eq('status', 'processing');
      }
    };
    const tr = await psFetch(paystackSecret, '/transfer', 'POST', {
      source: 'balance',
      amount: row.net_kobo,
      recipient: bank.recipient_code,
      reason: `PulsePlay Prize #${row.placement} — ${row.tournament_name}`,
      reference: row.reference,
    });
    if (!(tr.ok && tr.data?.data?.transfer_code)) {
      await release(tr.status);
      return json({ error: tr.data?.message ?? 'Paystack prize transfer failed' }, 502);
    }
    const transferCode = tr.data.data.transfer_code;
    // 'paid' only after the transfer.success webhook; until then it is in flight
    const finalStatus = tr.data.data.status === 'success' ? 'paid' : 'processing';

    const { data: updated, error } = await adminClient
      .from('tournament_payout_queue')
      .update({
        status: finalStatus,
        payout_channel: 'bank',
        transfer_code: transferCode,
        approved_by: user.id,
        approved_at: new Date().toISOString(),
        admin_notes: notes,
      })
      .eq('id', row.id)
      .select()
      .single();

    if (error) return json({ error: error.message }, 500);
    return json({ payout: updated });
  }

  // 8. ADMIN: REFUND PAYSTACK ORDER (Cancelled tournament / dispute)
  if (action === 'refund_order') {
    if (!isAdmin) return json({ error: 'Admin role required' }, 403);
    const reference = String(body.reference ?? '').trim();
    if (!reference) return json({ error: 'Order reference required' }, 400);

    const { data: order } = await adminClient
      .from('payment_orders').select('purpose, status').eq('reference', reference).maybeSingle();
    if (order?.status !== 'succeeded') return json({ error: 'Only a successful payment can be refunded' }, 400);
    // Wallet and token top-ups were already credited; returning the cash here would pay the user twice.
    if (order.purpose !== 'subscription') {
      return json({ error: 'Wallet top-ups cannot be refunded here yet' }, 400);
    }

    const rf = await psFetch(paystackSecret, '/refund', 'POST', {
      transaction: reference,
      merchant_note: String(body.reason ?? 'Tournament cancelled / admin refund'),
    });

    if (!rf.ok) {
      return json({ error: rf.data?.message ?? 'Paystack refund failed' }, 502);
    }

    await adminClient
      .from('payment_orders')
      .update({ status: 'refunded' })
      .eq('reference', reference);

    return json({ refunded: true, reference, provider_response: rf.data?.message ?? 'Refund queued' });
  }

  // 9. ADMIN: CREATE ORGANIZER SUBACCOUNT (Paystack Split Payments)
  if (action === 'create_subaccount') {
    if (!isAdmin) return json({ error: 'Admin role required' }, 403);
    const businessName = String(body.business_name ?? '').trim();
    const bankCode = String(body.bank_code ?? '').trim();
    const bankName = String(body.bank_name ?? '').trim();
    const accountNumber = String(body.account_number ?? '').replace(/\D/g, '');
    const pct = Number(body.percentage_charge ?? 15);
    if (!businessName || !bankCode || accountNumber.length !== 10) {
      return json({ error: 'Provide business name, bank, and 10-digit account number' }, 400);
    }

    const sub = await psFetch(paystackSecret, '/subaccount', 'POST', {
      business_name: businessName,
      settlement_bank: bankCode,
      account_number: accountNumber,
      percentage_charge: pct,
    });

    const subaccountCode = sub.data?.data?.subaccount_code ?? '';
    if (!subaccountCode) {
      return json({ error: sub.data?.message ?? 'Could not create Paystack subaccount' }, 502);
    }

    const { data: saved, error } = await adminClient
      .from('organizer_subaccounts')
      .insert({
        owner_user_id: user.id,
        business_name: businessName,
        bank_code: bankCode,
        bank_name: bankName || bankCode,
        account_number: accountNumber,
        percentage_charge: pct,
        subaccount_code: subaccountCode,
        status: 'active',
      })
      .select()
      .single();

    if (error) return json({ error: error.message }, 500);
    return json({ subaccount: saved });
  }

  return json({ error: `Unknown action: ${action}` }, 400);
});
