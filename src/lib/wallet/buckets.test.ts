import { describe, it, expect } from 'vitest';
import { computeWalletBuckets, checkRedemptionEligibility } from './buckets';

describe('computeWalletBuckets', () => {
  it('separates credits, entry_tokens, and prize balances accurately', () => {
    const result = computeWalletBuckets([
      { delta: 500, bucket: 'credits' },
      { delta: -200, bucket: 'credits' },
      { delta: 300, bucket: 'entry_tokens' },
      { delta: 1200, bucket: 'prize' },
      { delta: 50, bucket: null }, // defaults to credits
    ]);
    expect(result.credits).toBe(350);
    expect(result.entryTokens).toBe(300);
    expect(result.prize).toBe(1200);
    expect(result.total).toBe(1850);
  });
});

describe('checkRedemptionEligibility', () => {
  const baseItem = {
    cost_pp: 1000,
    min_gamercred: 800,
    stock_count: 10,
    is_active: true,
  };

  it('allows eligible user with sufficient balance, GamerCred, and stock', () => {
    expect(checkRedemptionEligibility(baseItem, 1500, 950)).toEqual({
      eligible: true,
      reason: null,
    });
  });

  it('blocks users below min_gamercred', () => {
    const res = checkRedemptionEligibility(baseItem, 2000, 600);
    expect(res.eligible).toBe(false);
    expect(res.reason).toContain('800 GamerCred');
  });

  it('blocks users with insufficient PulsePoints', () => {
    const res = checkRedemptionEligibility(baseItem, 750, 900);
    expect(res.eligible).toBe(false);
    expect(res.reason).toContain('250 more PP');
  });

  it('blocks out-of-stock or inactive items', () => {
    expect(checkRedemptionEligibility({ ...baseItem, stock_count: 0 }, 5000, 1200).eligible).toBe(false);
    expect(checkRedemptionEligibility({ ...baseItem, is_active: false }, 5000, 1200).eligible).toBe(false);
    // null stock_count = unlimited
    expect(checkRedemptionEligibility({ ...baseItem, stock_count: null }, 1000, 800).eligible).toBe(true);
  });
});
