// What a Paystack verify result means for a pending order. 'succeeded' is settled by the webhook handler.
// 'abandoned' waits 30 minutes (the payer may still be on checkout); a late charge.success still credits.
export function orderOutcome(paystackStatus: string, ageMs: number): 'succeeded' | 'failed' | 'abandoned' | 'pending' {
  if (paystackStatus === 'success') return 'succeeded';
  if (paystackStatus === 'failed' || paystackStatus === 'reversed') return 'failed';
  if (paystackStatus === 'abandoned' && ageMs > 30 * 60 * 1000) return 'abandoned';
  return 'pending';
}
