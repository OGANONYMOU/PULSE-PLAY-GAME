import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Wallet as WalletIcon, User, ArrowUpRight, ArrowDownRight,
  Gift, Coins, Ticket, Trophy, ArrowRight, Banknote,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/AuthContext';
import { useWallet } from '@/hooks/useWallet';
import { formatDistanceToNow } from 'date-fns';
import { FLAG_KEYS, getFlag } from '@/lib/featureFlags';
import { PaystackTopUpCard } from '@/components/wallet/PaystackTopUpCard';
import { FinanceSuiteTabs } from '@/components/wallet/FinanceSuiteTabs';
import { formatNairaFromKobo } from '@/lib/payments/paystack';
import { supabaseUntyped } from '@/lib/supabase';

interface NgnLedgerRow {
  id: string;
  delta_kobo: number;
  tx_type: string;
  description: string;
  created_at: string;
}

export function Wallet(): React.ReactElement {
  const { user, isLoading: authLoading } = useAuth();
  const { balance, buckets, transactions, loading, refresh } = useWallet(user?.id);
  const shopEnabled = getFlag(FLAG_KEYS.USE_REWARD_SHOP);
  const paystackEnabled = getFlag(FLAG_KEYS.USE_PAYSTACK_DEPOSITS);

  const [ngnBalanceKobo, setNgnBalanceKobo] = useState<number>(0);
  const [ngnTxns, setNgnTxns] = useState<NgnLedgerRow[]>([]);

  const userId = user?.id;
  const loadNgnWallet = useCallback(async () => {
    if (!userId) return;
    const sb = supabaseUntyped;
    const [balRes, txRes] = await Promise.all([
      sb.rpc('get_ngn_balance', { p_user_id: userId }),
      sb.from('ngn_wallet_ledger')
        .select('id, delta_kobo, tx_type, description, created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(20),
    ]);
    if (typeof balRes.data === 'number') setNgnBalanceKobo(balRes.data);
    setNgnTxns((txRes.data as NgnLedgerRow[]) ?? []);
  }, [userId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-on-mount; the loader owns its loading flag because retry/refresh reuse it
    loadNgnWallet();
  }, [loadNgnWallet]);

  const refreshAll = useCallback(async () => {
    await Promise.all([refresh(), loadNgnWallet()]);
  }, [refresh, loadNgnWallet]);

  if (authLoading) {
    return (
      <div className="min-h-screen pt-24">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 space-y-4">
          <div className="h-40 rounded-2xl bg-white/5 animate-pulse" />
          <div className="h-56 rounded-2xl bg-white/5 animate-pulse" />
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen pt-24 flex items-center justify-center px-6">
        <div className="text-center p-10 rounded-2xl bg-white/5 border border-border max-w-md w-full">
          <User className="w-16 h-16 mx-auto text-cyan-400 mb-4" />
          <h2 className="font-orbitron text-2xl font-bold text-white mb-2">Sign In Required</h2>
          <p className="text-white/50 text-sm mb-6">Please sign in to view your wallet.</p>
          <Button asChild className="bg-primary text-white w-full"><Link to="/signin">Sign In</Link></Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen pt-20 pb-16">
      <div className="max-w-3xl mx-auto px-4 sm:px-6">
        {/* Header / NGN Cash + PulsePoints 3-Bucket Breakdown */}
        <div className="gaming-card p-6 sm:p-8 mb-6">
          <div className="flex items-center justify-between gap-4 mb-4">
            <div className="flex items-center gap-2">
              <div className="w-10 h-10 rounded-xl bg-primary flex items-center justify-center">
                <WalletIcon className="w-5 h-5 text-white" />
              </div>
              <h1 className="font-orbitron text-xl sm:text-2xl font-bold text-white">Wallet</h1>
            </div>
            {shopEnabled && (
              <Button asChild size="sm" className="bg-cyan-500 hover:bg-cyan-400 text-black font-bold">
                <Link to="/shop">
                  <Gift className="w-4 h-4 mr-1.5" /> Reward Shop <ArrowRight className="w-3.5 h-3.5 ml-1" />
                </Link>
              </Button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-5">
            <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-4">
              <p className="text-emerald-300 text-xs uppercase tracking-wider mb-1 flex items-center gap-1.5 font-semibold">
                <Banknote className="w-3.5 h-3.5" /> NGN Cash Wallet
              </p>
              <p className="font-orbitron text-3xl sm:text-4xl font-black text-emerald-300">
                {formatNairaFromKobo(ngnBalanceKobo)}
              </p>
              <p className="text-[11px] text-white/70 mt-1">
                Fund via Paystack/DVA, convert to PP, P2P transfer, buy game coins, or withdraw to bank.
              </p>
            </div>

            <div className="rounded-xl bg-cyan-500/10 border border-cyan-500/30 p-4">
              <p className="text-cyan-300 text-xs uppercase tracking-wider mb-1 flex items-center gap-1.5 font-semibold">
                <Coins className="w-3.5 h-3.5" /> Total PulsePoints
              </p>
              <p className="font-orbitron text-3xl sm:text-4xl font-black text-primary">
                {loading ? '—' : balance.toLocaleString()} <span className="text-base font-bold text-white/70">PP</span>
              </p>
              <p className="text-[11px] text-white/70 mt-1">
                Enter tournaments or redeem PUBG UC, Free Fire Diamonds, CODM CP, eFootball Coins &amp; Airtime.
              </p>
            </div>
          </div>

          {/* 3-Bucket Ledger Breakdown (Credits / Entry Tokens / Prize Balance) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4 border-t border-white/10">
            <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3.5">
              <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-white/70 mb-1">
                <Coins className="w-3.5 h-3.5 text-cyan-400" /> Credits
              </div>
              <p className="font-orbitron text-lg font-bold text-white">
                {loading ? '—' : buckets.credits.toLocaleString()} <span className="text-xs text-white/70">PP</span>
              </p>
              <p className="text-[11px] text-white/70 mt-0.5">Earned &amp; shop redeemable</p>
            </div>

            <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3.5">
              <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-white/70 mb-1">
                <Ticket className="w-3.5 h-3.5 text-purple-400" /> Entry Tokens
              </div>
              <p className="font-orbitron text-lg font-bold text-white">
                {loading ? '—' : buckets.entryTokens.toLocaleString()} <span className="text-xs text-white/70">PP</span>
              </p>
              <p className="text-[11px] text-white/70 mt-0.5">Tournament entries only</p>
            </div>

            <div className="rounded-xl bg-white/[0.03] border border-white/10 p-3.5">
              <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-white/70 mb-1">
                <Trophy className="w-3.5 h-3.5 text-amber-400" /> Prize Balance
              </div>
              <p className="font-orbitron text-lg font-bold text-white">
                {loading ? '—' : buckets.prize.toLocaleString()} <span className="text-xs text-white/70">PP</span>
              </p>
              <p className="text-[11px] text-white/70 mt-0.5">Competition winnings</p>
            </div>
          </div>
        </div>

        {/* Full Paystack Financial Suite: NGN Deposit, DVA, KYC, Convert, P2P, Withdraw, Plans */}
        <FinanceSuiteTabs
          userId={user.id}
          ngnBalanceKobo={ngnBalanceKobo}
          ppBuckets={buckets}
          onUpdated={refreshAll}
        />

        {/* Quick Entry-Token Packs via Paystack */}
        {paystackEnabled && (
          <PaystackTopUpCard userId={user.id} onSettled={refreshAll} />
        )}

        {/* NGN Cash Transaction History */}
        {ngnTxns.length > 0 && (
          <div className="rounded-2xl bg-white/5 border border-border overflow-hidden mb-6">
            <div className="p-5 sm:p-6 border-b border-border">
              <h2 className="font-orbitron font-bold text-sm text-white">NGN Cash Ledger</h2>
            </div>
            <div className="p-5 sm:p-6 space-y-2">
              {ngnTxns.map((tx) => {
                const isCredit = tx.delta_kobo >= 0;
                return (
                  <div key={tx.id} className="flex items-center gap-3 p-3 rounded-xl bg-white/[0.03] border border-border">
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 ${isCredit ? 'bg-green-500/15' : 'bg-red-500/15'}`}>
                      {isCredit
                        ? <ArrowDownRight className="w-4 h-4 text-green-400" />
                        : <ArrowUpRight className="w-4 h-4 text-red-400" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-bold text-white truncate">{tx.description || tx.tx_type.replace(/_/g, ' ')}</p>
                      <p className="text-[11px] text-white/70">{formatDistanceToNow(new Date(tx.created_at), { addSuffix: true })} · {tx.tx_type.replace(/_/g, ' ')}</p>
                    </div>
                    <span className={`text-sm font-bold flex-shrink-0 ${isCredit ? 'text-emerald-300' : 'text-rose-300'}`}>
                      {isCredit ? '+' : '-'}{formatNairaFromKobo(Math.abs(tx.delta_kobo))}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* PulsePoints Transaction history */}
        <div className="rounded-2xl bg-white/5 border border-border overflow-hidden">
          <div className="p-5 sm:p-6 border-b border-border">
            <h2 className="font-orbitron font-bold text-sm text-white/80">PulsePoints History</h2>
          </div>
          <div className="p-5 sm:p-6">
            {loading ? (
              <div className="space-y-2">
                {[1, 2, 3].map((i) => <div key={i} className="h-14 rounded-xl bg-white/5 animate-pulse" />)}
              </div>
            ) : transactions.length === 0 ? (
              <div className="text-center py-10">
                <WalletIcon className="w-10 h-10 mx-auto text-white/50 mb-3" />
                <p className="text-white/70 text-sm">No PulsePoints transactions yet — your entry fees and prize payouts will show up here.</p>
              </div>
            ) : (
              <div className="space-y-2">
                {transactions.map((txn) => {
                  const isCredit = txn.amount >= 0;
                  return (
                    <div key={txn.id} className="flex items-center gap-3 p-3 rounded-xl bg-white/[0.03] border border-border">
                      <div className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 ${isCredit ? 'bg-green-500/15' : 'bg-red-500/15'}`}>
                        {isCredit
                          ? <ArrowDownRight className="w-4 h-4 text-green-400" />
                          : <ArrowUpRight className="w-4 h-4 text-red-400" />}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-bold text-white capitalize truncate">{txn.type.replace(/_/g, ' ')}</p>
                        <p className="text-[11px] text-white/70">{formatDistanceToNow(new Date(txn.created_at), { addSuffix: true })} · {txn.status}</p>
                      </div>
                      <span className={`text-sm font-bold flex-shrink-0 ${isCredit ? 'text-green-400' : 'text-red-400'}`}>
                        {isCredit ? '+' : ''}{txn.amount.toLocaleString()} PP
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
