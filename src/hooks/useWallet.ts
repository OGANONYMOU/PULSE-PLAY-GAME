import { useState, useEffect } from 'react';
import { walletSnapshot, type WalletTxnRow } from '@/lib/rpc';

export type WalletTxn = WalletTxnRow;

export function useWallet(userId: string | undefined) {
  const [balance, setBalance] = useState(0);
  const [transactions, setTransactions] = useState<WalletTxn[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!userId) {
      setBalance(0);
      setTransactions([]);
      setLoading(false);
      return;
    }

    let cancelled = false;

    const run = async () => {
      setLoading(true);
      const snap = await walletSnapshot(userId);
      if (cancelled) return;
      setBalance(snap.balance);
      setTransactions(snap.transactions);
      setLoading(false);
    };

    run();
    return () => { cancelled = true; };
  }, [userId]);

  return { balance, transactions, loading };
}
