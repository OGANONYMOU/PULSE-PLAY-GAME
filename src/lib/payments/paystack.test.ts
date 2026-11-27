import { describe, it, expect } from 'vitest';
import {
  PAYSTACK_TOKEN_PACKS,
  getPaystackKeyMode,
  nairaToKobo,
  koboToNaira,
  verifyPaystackHmac512,
} from './paystack';

describe('paystack helpers', () => {
  it('detects sandbox (pk_test_), live (pk_live_), unconfigured, and invalid keys', () => {
    expect(getPaystackKeyMode('pk_test_1234567890')).toBe('test');
    expect(getPaystackKeyMode('pk_live_1234567890')).toBe('live');
    expect(getPaystackKeyMode('')).toBe('unconfigured');
    expect(getPaystackKeyMode('sk_test_never_put_secret_in_frontend')).toBe('invalid');
  });

  it('converts Naira <-> Kobo accurately and validates pack math', () => {
    expect(nairaToKobo(1000)).toBe(100_000);
    expect(koboToNaira(250_000)).toBe(2500);
    for (const pack of PAYSTACK_TOKEN_PACKS) {
      expect(pack.amountKobo).toBe(nairaToKobo(pack.naira));
      expect(pack.tokens).toBeGreaterThan(0);
    }
  });

  it('verifies HMAC-SHA512 Paystack webhook signatures and rejects tampered payloads', async () => {
    const secret = 'sk_test_unit_secret';
    const body = JSON.stringify({ event: 'charge.success', data: { reference: 'PP-TEST-1', amount: 100000 } });
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-512' }, false, ['sign']);
    const mac = await crypto.subtle.sign('HMAC', key, enc.encode(body));
    const sig = Array.from(new Uint8Array(mac)).map((b) => b.toString(16).padStart(2, '0')).join('');

    expect(await verifyPaystackHmac512(secret, body, sig)).toBe(true);
    expect(await verifyPaystackHmac512(secret, body + ' ', sig)).toBe(false);
    expect(await verifyPaystackHmac512('wrong_secret', body, sig)).toBe(false);
  });
});
