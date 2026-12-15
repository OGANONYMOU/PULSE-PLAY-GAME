import { describe, expect, it } from 'vitest';
import { GENERIC_ERROR, userMessage } from './userMessage';

describe('userMessage', () => {
  it.each([
    'Edge Function returned a non-2xx status code',
    'permission denied for function get_ngn_balance',
    'new row violates row-level security policy for table "posts"',
    "Cannot read properties of undefined (reading 'x')",
    'Failed to fetch',
    'PAYSTACK_SECRET_KEY is not configured',
    'duplicate key value violates unique constraint "profiles_pkey"',
    '',
  ])('masks %s', (raw) => expect(userMessage(raw)).toBe(GENERIC_ERROR));

  it('keeps plain sentences', () => {
    expect(userMessage(new Error('Insufficient balance'))).toBe('Insufficient balance');
    expect(userMessage('Minimum deposit is ₦100')).toBe('Minimum deposit is ₦100');
    expect(userMessage(undefined, 'Deposit failed')).toBe('Deposit failed');
  });
});
