// ═══════════════════════════════════════════════════════════════════════════════
// PulsePlay — 3-Bucket Wallet Ledger & Shop Eligibility Helpers
// Separates Credits (earned/non-withdrawable), Entry Tokens, and Prize Balance.
// ═══════════════════════════════════════════════════════════════════════════════

export type WalletBucketKind = 'credits' | 'entry_tokens' | 'prize';

export interface WalletBuckets {
  credits: number;
  entryTokens: number;
  prize: number;
  total: number;
}

export interface LedgerEntryLike {
  delta: number;
  bucket?: string | null;
}

export interface ShopItemEligibilityInput {
  cost_pp: number;
  min_gamercred: number;
  stock_count: number | null;
  is_active: boolean;
}

export interface RedemptionEligibility {
  eligible: boolean;
  reason: string | null;
}

export function computeWalletBuckets(rows: LedgerEntryLike[]): WalletBuckets {
  let credits = 0;
  let entryTokens = 0;
  let prize = 0;

  for (const row of rows) {
    const d = Number(row.delta) || 0;
    if (row.bucket === 'prize') prize += d;
    else if (row.bucket === 'entry_tokens') entryTokens += d;
    else credits += d;
  }

  return {
    credits,
    entryTokens,
    prize,
    total: credits + entryTokens + prize,
  };
}

export function checkRedemptionEligibility(
  item: ShopItemEligibilityInput,
  userBalance: number,
  userGamerCred: number
): RedemptionEligibility {
  if (!item.is_active) {
    return { eligible: false, reason: 'Currently unavailable' };
  }
  if (item.stock_count !== null && item.stock_count <= 0) {
    return { eligible: false, reason: 'Out of stock' };
  }
  if (userGamerCred < item.min_gamercred) {
    return {
      eligible: false,
      reason: `Requires ${item.min_gamercred} GamerCred (you have ${userGamerCred})`,
    };
  }
  if (userBalance < item.cost_pp) {
    return {
      eligible: false,
      reason: `Need ${(item.cost_pp - userBalance).toLocaleString()} more PP`,
    };
  }
  return { eligible: true, reason: null };
}
