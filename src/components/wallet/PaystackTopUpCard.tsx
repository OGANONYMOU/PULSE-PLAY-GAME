import React, { useEffect, useState, useCallback } from 'react';
import { CreditCard, ShieldCheck, Loader2, CheckCircle2, Clock, XCircle } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { toast } from 'sonner';
import { supabaseUntyped } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import {
  PAYSTACK_TOKEN_PACKS,
  callPaystackFinance,
  initializePaystackTopUp,
  koboToNaira,
  type PaystackTokenPack,
} from '@/lib/payments/paystack';

interface PaymentOrderRow {
  id: string;
  reference: string;
  mode: 'test' | 'live';
  amount_kobo: number;
  currency: string;
  tokens_credited: number;
  status: string;
  created_at: string;
  metadata?: { purpose?: string } | null;
}

interface PaystackTopUpCardProps {
  userId: string;
  onSettled?: () => void;
}

export function PaystackTopUpCard({ userId, onSettled }: PaystackTopUpCardProps): React.ReactElement {
  const [selectedPack, setSelectedPack] = useState<PaystackTokenPack['id']>('pack_1000');
  const [submitting, setSubmitting] = useState(false);
  const [orders, setOrders] = useState<PaymentOrderRow[]>([]);
  const [paystackMode, setPaystackMode] = useState<'test' | 'live' | 'unconfigured'>('unconfigured');

  const loadOrders = useCallback(async () => {
    const { data } = await supabaseUntyped
      .from('payment_orders')
      .select('id, reference, mode, amount_kobo, currency, tokens_credited, status, created_at, metadata')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(5);
    setOrders((data as PaymentOrderRow[]) ?? []);
  }, [userId]);

  useEffect(() => {
    loadOrders();
    callPaystackFinance<{ mode: 'test' | 'live' }>('get_mode')
      .then(({ mode }) => setPaystackMode(mode))
      .catch(() => setPaystackMode('unconfigured'));
    const params = new URLSearchParams(window.location.search);
    if (params.get('reference') || params.get('paystack_ref')) {
      toast.info('Payment callback received — refreshing Entry Tokens balance…');
      window.dispatchEvent(new Event('pulseplay:wallet-updated'));
      onSettled?.();
    }
  }, [loadOrders, onSettled]);

  // Ask the server to verify pending payments: now, then 2s, 4s, 8s, then every 15s (about 9 minutes).
  const pending = orders.filter((o) => o.status === 'pending' && o.mode === paystackMode).map((o) => o.reference).join();
  useEffect(() => {
    if (!pending) return;
    let timer: number;
    let tries = 0;
    let stopped = false;
    const check = async () => {
      try {
        const { results } = await callPaystackFinance<{ results: { status: string }[] }>('verify_pending');
        if (stopped) return;
        if (results.some((r) => r.status !== 'pending')) {
          if (results.some((r) => r.status === 'succeeded')) toast.success('Payment successful. Your wallet is updated.');
          else toast.error('Payment was not completed. Please try again.');
          window.dispatchEvent(new Event('pulseplay:wallet-updated'));
          onSettled?.();
          await loadOrders();
        }
      } catch {
        // network blip: the next attempt covers it
      }
      if (!stopped && ++tries < 40) timer = window.setTimeout(check, Math.min(2000 * 2 ** (tries - 1), 15000));
    };
    check();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [pending, onSettled, loadOrders]);

  const handleCheckout = async () => {
    setSubmitting(true);
    try {
      const res = await initializePaystackTopUp(selectedPack);
      toast.success('Redirecting to Paystack Checkout…');
      window.location.href = res.authorization_url;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to start Paystack checkout');
    } finally {
      setSubmitting(false);
    }
  };

  const activePack = PAYSTACK_TOKEN_PACKS.find((p) => p.id === selectedPack) ?? PAYSTACK_TOKEN_PACKS[1];

  return (
    <div className="rounded-2xl bg-white/[0.03] border border-cyan-500/30 p-5 sm:p-6 mb-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CreditCard className="w-5 h-5 text-cyan-400" />
          <h2 className="font-orbitron font-bold text-sm sm:text-base text-white">
            Top Up Entry Tokens (Paystack)
          </h2>
        </div>
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-400 text-black">
          {paystackMode === 'live' ? 'LIVE' : 'PAYMENTS UNAVAILABLE'}
        </span>
      </div>

      <p className="text-xs text-white/70">
        Fund your <strong>Entry Tokens</strong> bucket via Paystack (Card, Bank Transfer, USSD).
        Credits are settled automatically on server-verified Paystack webhooks.
      </p>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {PAYSTACK_TOKEN_PACKS.map((pack) => {
          const isSelected = pack.id === selectedPack;
          return (
            <button
              key={pack.id}
              type="button"
              onClick={() => setSelectedPack(pack.id)}
              className={`rounded-xl p-3 text-left border transition-colors ${
                isSelected
                  ? 'bg-cyan-500/15 border-cyan-400 text-white'
                  : 'bg-black/30 border-white/10 text-white/80 hover:border-white/25'
              }`}
            >
              <p className="text-[11px] text-white/70">{pack.label}</p>
              <p className="font-orbitron text-base font-black text-white mt-0.5">
                ₦{pack.naira.toLocaleString()}
              </p>
              <p className="text-[11px] text-cyan-300 font-semibold">
                +{pack.tokens.toLocaleString()} Tokens
              </p>
            </button>
          );
        })}
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
        <span className="text-[11px] text-white/70 flex items-center gap-1.5">
          <ShieldCheck className="w-4 h-4 text-emerald-400 flex-shrink-0" />
          Secured by Paystack HMAC-SHA512 webhook verification
        </span>
        <Button
          type="button"
          onClick={handleCheckout}
          disabled={submitting || paystackMode === 'unconfigured'}
          className="bg-cyan-400 hover:bg-cyan-300 text-black font-bold shrink-0"
        >
          {submitting ? (
            <><Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> Initializing…</>
          ) : (
            `Pay ₦${activePack.naira.toLocaleString()} with Paystack`
          )}
        </Button>
      </div>

      {orders.length > 0 && (
        <div className="pt-3 border-t border-white/10 space-y-2">
          <p className="text-[11px] uppercase tracking-wider text-white/70 font-semibold">
            Recent Paystack Deposits
          </p>
          {orders.map((ord) => (
            <div
              key={ord.id}
              className="flex items-center justify-between gap-2 text-xs p-2.5 rounded-lg bg-black/30 border border-white/10"
            >
              <div className="min-w-0">
                <p className="font-mono text-white truncate">{ord.reference}</p>
                <p className="text-[11px] text-white/70">
                  ₦{koboToNaira(ord.amount_kobo).toLocaleString()} →{' '}
                  {ord.metadata?.purpose === 'ngn_deposit' || (ord.tokens_credited <= 1 && ord.amount_kobo >= 10000)
                    ? 'NGN Cash Wallet'
                    : `+${ord.tokens_credited.toLocaleString()} Tokens`}{' '}
                  · {formatDistanceToNow(new Date(ord.created_at), { addSuffix: true })}
                </p>
              </div>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-bold uppercase inline-flex items-center gap-1 shrink-0 ${
                  ord.status === 'succeeded'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : ord.status === 'failed' || ord.status === 'abandoned'
                      ? 'bg-rose-500/20 text-rose-300'
                      : 'bg-amber-500/20 text-amber-200'
                }`}
              >
                {ord.status === 'succeeded' ? (
                  <CheckCircle2 className="w-3 h-3" />
                ) : ord.status === 'failed' || ord.status === 'abandoned' ? (
                  <XCircle className="w-3 h-3" />
                ) : (
                  <Clock className="w-3 h-3" />
                )}
                {ord.status === 'succeeded' ? 'successful' : ord.status === 'abandoned' ? 'failed' : ord.status}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
