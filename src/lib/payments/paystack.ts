// ═══════════════════════════════════════════════════════════════════════════════
// PulsePlay — Paystack Financial Suite Client Helpers
// Frontend NEVER holds PAYSTACK_SECRET_KEY — all Paystack API calls, checkout
// initialization, transfers, DVA, KYC, refunds, and webhook settlement run
// authoritatively inside Supabase Edge Functions.
// ═══════════════════════════════════════════════════════════════════════════════

import { supabase } from '@/lib/supabase';

export interface PaystackTokenPack {
  id: 'pack_500' | 'pack_1000' | 'pack_2500' | 'pack_5000';
  naira: number;
  amountKobo: number;
  tokens: number;
  label: string;
  popular?: boolean;
}

export const PAYSTACK_TOKEN_PACKS: PaystackTokenPack[] = [
  { id: 'pack_500',  naira: 500,  amountKobo: 50_000,  tokens: 500,  label: 'Starter Pack' },
  { id: 'pack_1000', naira: 1000, amountKobo: 100_000, tokens: 1000, label: 'Competitor Pack', popular: true },
  { id: 'pack_2500', naira: 2500, amountKobo: 250_000, tokens: 2500, label: 'Squad Pack' },
  { id: 'pack_5000', naira: 5000, amountKobo: 500_000, tokens: 5000, label: 'Pro Season Pack' },
];

export type PaystackKeyMode = 'test' | 'live' | 'unconfigured' | 'invalid';

export function getPaystackPublicKey(): string {
  return (import.meta.env.VITE_PAYSTACK_PUBLIC_KEY ?? '').trim();
}

export function getPaystackKeyMode(publicKey: string): PaystackKeyMode {
  const k = publicKey.trim();
  if (!k) return 'unconfigured';
  if (k.startsWith('pk_test_')) return 'test';
  if (k.startsWith('pk_live_')) return 'live';
  return 'invalid';
}

export function nairaToKobo(naira: number): number {
  if (!Number.isFinite(naira) || naira <= 0) return 0;
  return Math.round(naira * 100);
}

export function koboToNaira(kobo: number): number {
  if (!Number.isFinite(kobo) || kobo <= 0) return 0;
  return kobo / 100;
}

export function formatNairaFromKobo(kobo: number): string {
  const naira = (Number(kobo) || 0) / 100;
  return `₦${naira.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** HMAC-SHA512 verification helper (mirrors paystack-webhook Edge Function). */
export async function verifyPaystackHmac512(
  secret: string,
  rawBody: string,
  signatureHex: string
): Promise<boolean> {
  if (!secret || !signatureHex) return false;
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

  if (expected.length !== signatureHex.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ signatureHex.toLowerCase().charCodeAt(i);
  }
  return diff === 0;
}

export interface PaystackInitResponse {
  reference: string;
  authorization_url: string;
  access_code?: string;
  mode: 'test' | 'live';
  purpose?: string;
}

export async function initializePaystackTopUp(
  packId: PaystackTokenPack['id']
): Promise<PaystackInitResponse> {
  const callbackUrl = `${window.location.origin}/wallet`;
  const { data, error } = await supabase.functions.invoke('paystack-initialize', {
    body: { purpose: 'entry_tokens', pack_id: packId, callback_url: callbackUrl },
  });
  if (error) throw new Error(error.message || 'Unable to start Paystack checkout');
  if (!data?.authorization_url) {
    throw new Error((data as { error?: string } | null)?.error ?? 'Paystack checkout URL missing');
  }
  return data as PaystackInitResponse;
}

export async function initializePaystackNgnDeposit(
  amountNgn: number,
  subaccountCode?: string
): Promise<PaystackInitResponse> {
  const callbackUrl = `${window.location.origin}/wallet`;
  const { data, error } = await supabase.functions.invoke('paystack-initialize', {
    body: {
      purpose: 'ngn_deposit',
      amount_ngn: amountNgn,
      callback_url: callbackUrl,
      ...(subaccountCode ? { subaccount_code: subaccountCode } : {}),
    },
  });
  if (error) throw new Error(error.message || 'Unable to start NGN deposit');
  if (!data?.authorization_url) {
    throw new Error((data as { error?: string } | null)?.error ?? 'Paystack checkout URL missing');
  }
  return data as PaystackInitResponse;
}

export async function initializePaystackSubscription(
  planSlug: 'vip_monthly' | 'organizer_pro_monthly'
): Promise<PaystackInitResponse> {
  const callbackUrl = `${window.location.origin}/wallet`;
  const { data, error } = await supabase.functions.invoke('paystack-initialize', {
    body: { purpose: 'subscription', plan_slug: planSlug, callback_url: callbackUrl },
  });
  if (error) throw new Error(error.message || 'Unable to start subscription checkout');
  if (!data?.authorization_url) {
    throw new Error((data as { error?: string } | null)?.error ?? 'Paystack checkout URL missing');
  }
  return data as PaystackInitResponse;
}

export async function callPaystackFinance<T = Record<string, unknown>>(
  action: string,
  payload: Record<string, unknown> = {}
): Promise<T> {
  const { data, error } = await supabase.functions.invoke('paystack-finance', {
    body: { action, ...payload },
  });
  if (error) throw new Error(error.message || `Paystack finance action "${action}" failed`);
  if ((data as { error?: string } | null)?.error) {
    throw new Error((data as { error: string }).error);
  }
  return data as T;
}
