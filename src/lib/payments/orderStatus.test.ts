import { expect, it } from 'vitest';
import { orderOutcome } from '../../../supabase/functions/_shared/order-status';

it('only finalises what Paystack has finalised', () => {
  expect(orderOutcome('success', 0)).toBe('succeeded');
  expect(orderOutcome('failed', 0)).toBe('failed');
  expect(orderOutcome('abandoned', 60_000)).toBe('pending');
  expect(orderOutcome('abandoned', 3_600_000)).toBe('abandoned');
  for (const s of ['ongoing', 'pending', 'processing', 'queued', '']) expect(orderOutcome(s, 9e9)).toBe('pending');
});
