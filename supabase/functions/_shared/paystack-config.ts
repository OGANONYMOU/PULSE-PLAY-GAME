export type PaystackRuntimeConfig = { mode: 'live'; secret: string } | { error: string };

// Production is live-only. Sandbox/test payments are exercised locally against the disposable DB, never here.
export function getPaystackRuntimeConfig(): PaystackRuntimeConfig {
  if (Deno.env.get('PAYSTACK_MODE')?.trim().toLowerCase() !== 'live') {
    return { error: 'PAYSTACK_MODE must be set to live.' };
  }
  const secret = Deno.env.get('PAYSTACK_SECRET_KEY') ?? '';
  if (!secret.startsWith('sk_live_')) return { error: 'PAYSTACK_SECRET_KEY must be a sk_live_ key.' };
  return { mode: 'live', secret };
}
