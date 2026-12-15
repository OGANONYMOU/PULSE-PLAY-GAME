export type PaystackMode = 'test' | 'live';

export type PaystackRuntimeConfig =
  | { mode: PaystackMode; secret: string; isTestMode: boolean }
  | { error: string };

export function getPaystackRuntimeConfig(): PaystackRuntimeConfig {
  const mode = Deno.env.get('PAYSTACK_MODE')?.trim().toLowerCase();
  const secret = Deno.env.get('PAYSTACK_SECRET_KEY') ?? '';
  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const isLocalEnvironment = /^http:\/\/(localhost|127\.0\.0\.1|kong)(:\d+)?$/i.test(supabaseUrl);

  if (mode !== 'test' && mode !== 'live') {
    return { error: 'PAYSTACK_MODE must be explicitly set to test or live.' };
  }
  if (mode === 'test' && !isLocalEnvironment) {
    return { error: 'Sandbox payments are disabled in this environment.' };
  }
  if (!secret) return { error: 'PAYSTACK_SECRET_KEY is not configured.' };

  const expectedPrefix = mode === 'live' ? 'sk_live_' : 'sk_test_';
  if (!secret.startsWith(expectedPrefix)) {
    return { error: `PAYSTACK_SECRET_KEY must use the ${expectedPrefix} prefix for ${mode} mode.` };
  }

  return { mode, secret, isTestMode: mode === 'test' };
}
