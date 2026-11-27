import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/lib/supabase';
import { computeWalletBuckets, type WalletBuckets, type LedgerEntryLike } from '@/lib/wallet/buckets';

export type WalletTxn = {
  id: string;
  type: string;
  amount: number;
  currency: string;
  status: string;
  notes: string | null;
  created_at: string;
  tournament_id: string;
};

const EMPTY_BUCKETS: WalletBuckets = { credits: 0, entryTokens: 0, prize: 0, total: 0 };

export function useWallet(userId: string | undefined) {
  const [balance, setBalance] = useState(0);
  const [buckets, setBuckets] = useState<WalletBuckets>(EMPTY_BUCKETS);
  const [transactions, setTransactions] = useState<WalletTxn[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!userId) {
      setBalance(0);
      setBuckets(EMPTY_BUCKETS);
      setTransactions([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    const [{ data: ledger }, { data: txns }] = await Promise.all([
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (supabase as any).from('pulsepoints_ledger')
        .select('delta, bucket')
        .eq('user_id', userId),
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (supabase as any).from('tournament_wallet_transactions')
        .select('id, type, amount, currency, status, notes, created_at, tournament_id')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(25),
    ]);

    const computed = computeWalletBuckets((ledger as LedgerEntryLike[]) ?? []);
    setBuckets(computed);
    setBalance(computed.total);
    setTransactions((txns as WalletTxn[]) ?? []);
    setLoading(false);
  }, [userId]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (active) await load();
    };
    run();
    const onUpdate = () => { if (active) void load(); };
    window.addEventListener('pulseplay:wallet-updated', onUpdate);
    return () => {
      active = false;
      window.removeEventListener('pulseplay:wallet-updated', onUpdate);
    };
  }, [load]);

  return { balance, buckets, transactions, loading, refresh: load };
}
