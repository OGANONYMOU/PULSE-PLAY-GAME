import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  Gift, Coins, ShieldCheck, Smartphone, Ticket, Gamepad2,
  CheckCircle2, Clock, XCircle, Copy, Loader2, Sparkles, ArrowRight,
} from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { useWallet } from '@/hooks/useWallet';
import { SEO } from '@/components/SEO';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { checkRedemptionEligibility } from '@/lib/wallet/buckets';

interface ShopItem {
  id: string;
  slug: string;
  title: string;
  description: string;
  category: 'game_topup' | 'airtime_data' | 'entry_ticket' | 'cosmetic';
  game_tag: string;
  cost_pp: number;
  min_gamercred: number;
  stock_count: number | null;
  is_active: boolean;
  requires_delivery_id: boolean;
  delivery_id_label: string;
}

interface RedemptionRow {
  id: string;
  item_id: string;
  cost_pp: number;
  delivery_target: string;
  status: 'pending' | 'fulfilled' | 'rejected' | 'refunded';
  voucher_code: string | null;
  admin_notes: string | null;
  created_at: string;
  reward_shop_items?: { title: string; game_tag: string } | null;
}

const CATEGORIES = [
  { key: 'all', label: 'All Rewards', Icon: Gift },
  { key: 'game_topup', label: 'Game Top-Ups', Icon: Gamepad2 },
  { key: 'airtime_data', label: 'Airtime & Data', Icon: Smartphone },
  { key: 'entry_ticket', label: 'Entry Tickets', Icon: Ticket },
] as const;

export function RewardShop(): React.ReactElement {
  const { user, profile, isAuthenticated } = useAuth();
  const { balance, refresh: refreshWallet } = useWallet(user?.id);

  const [items, setItems] = useState<ShopItem[]>([]);
  const [redemptions, setRedemptions] = useState<RedemptionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [category, setCategory] = useState<string>('all');

  // Redemption dialog state
  const [selectedItem, setSelectedItem] = useState<ShopItem | null>(null);
  const [payMethod, setPayMethod] = useState<'pp' | 'ngn'>('pp');
  const [deliveryTarget, setDeliveryTarget] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [ngnBalanceKobo, setNgnBalanceKobo] = useState(0);
  const [ngnPerPp, setNgnPerPp] = useState(10);

  const gamerCred = Number((profile as { gamercred_score?: number } | null)?.gamercred_score ?? 0);

  const loadShop = useCallback(async () => {
    setLoading(true);
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const sb = supabase as any;
      const { data: itemRows } = await sb
        .from('reward_shop_items')
        .select('*')
        .eq('is_active', true)
        .order('cost_pp', { ascending: true });

      setItems((itemRows as ShopItem[]) ?? []);

      if (user?.id) {
        const [{ data: cfg }, { data: redRows }, { data: ngnBal }] = await Promise.all([
          sb.from('finance_settings').select('ngn_per_pp').eq('id', 1).maybeSingle(),
          sb.from('reward_redemptions')
            .select('id, item_id, cost_pp, delivery_target, status, voucher_code, admin_notes, created_at, reward_shop_items(title, game_tag)')
            .eq('user_id', user.id)
            .order('created_at', { ascending: false })
            .limit(20),
          sb.rpc('get_ngn_balance', { p_user_id: user.id }),
        ]);
        if (cfg?.ngn_per_pp) setNgnPerPp(Number(cfg.ngn_per_pp));
        setRedemptions((redRows as RedemptionRow[]) ?? []);
        if (typeof ngnBal === 'number') setNgnBalanceKobo(ngnBal);
      }
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    loadShop();
  }, [loadShop]);

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItem || !user?.id) return;
    setSubmitting(true);
    try {
      const target = selectedItem.requires_delivery_id ? deliveryTarget.trim() : profile?.username ?? 'account';
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const sb = supabase as any;
      if (payMethod === 'ngn') {
        const { error } = await sb.rpc('buy_shop_item_with_ngn', {
          p_item_id: selectedItem.id,
          p_delivery_target: target,
        });
        if (error) throw error;
        toast.success(`Purchased ${selectedItem.title} with NGN Cash!`);
      } else {
        const { error } = await sb.rpc('redeem_reward_item', {
          p_item_id: selectedItem.id,
          p_delivery_target: target,
        });
        if (error) throw error;
        toast.success(`Redeemed ${selectedItem.title} with PulsePoints!`);
      }

      setSelectedItem(null);
      setDeliveryTarget('');
      window.dispatchEvent(new Event('pulseplay:wallet-updated'));
      await Promise.all([loadShop(), refreshWallet()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Redemption failed');
    } finally {
      setSubmitting(false);
    }
  };

  const copyCode = (code: string) => {
    navigator.clipboard.writeText(code);
    toast.success('Voucher code copied!');
  };

  const filteredItems = category === 'all' ? items : items.filter((i) => i.category === category);

  return (
    <div className="min-h-screen pt-20 pb-24 px-4 sm:px-6">
      <SEO
        title="Reward Shop — Redeem PulsePoints for UC, Diamonds & Airtime"
        description="Spend your earned PulsePoints on PUBG UC, Free Fire Diamonds, CODM CP, Nigerian Airtime/Data, and VIP Tournament Entry Tickets."
        url="/shop"
      />

      <div className="max-w-6xl mx-auto space-y-8">
        {/* Hero / Balance Strip */}
        <div className="gaming-card p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cyan-500/15 border border-cyan-500/30 text-cyan-300 text-xs font-semibold">
              <Sparkles className="w-3.5 h-3.5" /> PulsePoints Digital Economy
            </div>
            <h1 className="font-orbitron text-2xl sm:text-3xl font-black text-white">
              PulsePlay Reward Shop
            </h1>
            <p className="text-sm text-white/65 max-w-xl">
              Turn your tournament wins, clips, and daily streaks into PUBG UC, Free Fire Diamonds,
              CODM CP, Nigerian airtime/data vouchers, and tournament entry passes.
            </p>
          </div>

          {isAuthenticated ? (
            <div className="flex flex-col sm:flex-row gap-3 shrink-0">
              <div className="rounded-xl bg-black/40 border border-emerald-500/30 px-4 py-3">
                <p className="text-[11px] uppercase tracking-wider text-emerald-300/80">
                  NGN Cash
                </p>
                <p className="font-orbitron text-xl font-black text-emerald-300">
                  ₦{(ngnBalanceKobo / 100).toLocaleString('en-NG', { maximumFractionDigits: 0 })}
                </p>
              </div>
              <div className="rounded-xl bg-black/40 border border-white/10 px-4 py-3">
                <p className="text-[11px] uppercase tracking-wider text-white/60 flex items-center gap-1">
                  <Coins className="w-3.5 h-3.5 text-cyan-400" /> Balance
                </p>
                <p className="font-orbitron text-xl font-black text-cyan-300">
                  {balance.toLocaleString()} <span className="text-xs text-white/60">PP</span>
                </p>
              </div>
              <div className="rounded-xl bg-black/40 border border-white/10 px-4 py-3">
                <p className="text-[11px] uppercase tracking-wider text-white/60 flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" /> GamerCred
                </p>
                <p className="font-orbitron text-xl font-black text-emerald-300">{gamerCred}</p>
              </div>
            </div>
          ) : (
            <Button asChild className="bg-cyan-500 hover:bg-cyan-400 text-black font-bold shrink-0">
              <Link to="/signin?next=/shop">
                Sign In to Redeem <ArrowRight className="w-4 h-4 ml-1.5" />
              </Link>
            </Button>
          )}
        </div>

        {/* Category Filter Tabs */}
        <div className="flex flex-wrap gap-2">
          {CATEGORIES.map(({ key, label, Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => setCategory(key)}
              className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition-colors ${
                category === key
                  ? 'bg-cyan-500 text-black border-cyan-400'
                  : 'bg-white/5 text-white/70 border-white/10 hover:bg-white/10'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {label}
            </button>
          ))}
        </div>

        {/* Catalog Grid */}
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-56 rounded-2xl bg-white/5 animate-pulse" />
            ))}
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="rounded-2xl border border-border bg-white/5 p-10 text-center">
            <Gift className="w-10 h-10 text-white/40 mx-auto mb-2" />
            <p className="text-sm text-white/60">No rewards in this category right now.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredItems.map((item) => {
              const check = isAuthenticated
                ? checkRedemptionEligibility(item, balance, gamerCred)
                : { eligible: false, reason: 'Sign in to redeem' };

              return (
                <div
                  key={item.id}
                  className="rounded-2xl border border-border bg-white/[0.03] hover:border-cyan-500/40 transition-colors p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                        {item.game_tag}
                      </span>
                      {item.stock_count !== null && (
                        <span className="text-[11px] text-white/50">{item.stock_count} left</span>
                      )}
                    </div>
                    <h2 className="font-orbitron font-bold text-base text-white">{item.title}</h2>
                    <p className="text-xs text-white/60 leading-relaxed">{item.description}</p>
                    {item.min_gamercred > 0 && (
                      <p className="text-[11px] text-emerald-300/80 flex items-center gap-1">
                        <ShieldCheck className="w-3.5 h-3.5" /> Min GamerCred: {item.min_gamercred}
                      </p>
                    )}
                  </div>

                  <div className="pt-3 border-t border-white/10 flex items-center justify-between gap-2">
                    <div>
                      <p className="font-orbitron text-base font-black text-white">
                        {item.cost_pp.toLocaleString()} <span className="text-xs text-cyan-400">PP</span>
                      </p>
                      <p className="text-[11px] text-emerald-300 font-semibold">
                        or ₦{(item.cost_pp * ngnPerPp).toLocaleString()}
                      </p>
                    </div>
                    <div className="flex gap-1.5">
                      <Button
                        size="sm"
                        disabled={!check.eligible}
                        onClick={() => {
                          setPayMethod('pp');
                          setSelectedItem(item);
                          setDeliveryTarget('');
                        }}
                        className="bg-cyan-500 hover:bg-cyan-400 text-black font-bold disabled:opacity-40 text-xs"
                      >
                        Redeem PP
                      </Button>
                      <Button
                        size="sm"
                        disabled={!isAuthenticated || ngnBalanceKobo < item.cost_pp * ngnPerPp * 100}
                        onClick={() => {
                          setPayMethod('ngn');
                          setSelectedItem(item);
                          setDeliveryTarget('');
                        }}
                        className="bg-emerald-500 hover:bg-emerald-400 text-black font-bold disabled:opacity-40 text-xs"
                      >
                        Buy ₦
                      </Button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Inline Redemption Confirmation Modal */}
        {selectedItem && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Confirm redemption of ${selectedItem.title}`}
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <form
              onSubmit={handleRedeem}
              className="max-w-md w-full rounded-2xl border border-cyan-500/40 bg-[#0d111a] p-6 space-y-4 shadow-2xl"
            >
              <div className="space-y-1">
                <p className="text-[11px] uppercase tracking-wider text-cyan-400 font-bold">
                  Confirm Redemption
                </p>
                <h3 className="font-orbitron text-lg font-bold text-white">{selectedItem.title}</h3>
                <p className="text-xs text-white/60">
                  Cost:{' '}
                  <strong className="text-white">
                    {payMethod === 'ngn'
                      ? `₦${(selectedItem.cost_pp * ngnPerPp).toLocaleString()} (NGN Cash Wallet)`
                      : `${selectedItem.cost_pp.toLocaleString()} PP`}
                  </strong>{' '}
                  (deducted immediately; refunded automatically if rejected).
                </p>
              </div>

              {selectedItem.requires_delivery_id && (
                <div>
                  <label className="text-xs text-white/70 block mb-1.5 font-medium">
                    {selectedItem.delivery_id_label}
                  </label>
                  <Input
                    value={deliveryTarget}
                    onChange={(e) => setDeliveryTarget(e.target.value)}
                    placeholder={`Enter your ${selectedItem.delivery_id_label}`}
                    required
                    minLength={3}
                    className="bg-black/50 border-border text-white"
                  />
                </div>
              )}

              <div className="flex gap-2 justify-end pt-2">
                <Button type="button" variant="ghost" onClick={() => setSelectedItem(null)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={submitting} className="bg-cyan-500 hover:bg-cyan-400 text-black font-bold">
                  {submitting
                    ? <Loader2 className="w-4 h-4 animate-spin" />
                    : payMethod === 'ngn'
                      ? `Confirm (₦${(selectedItem.cost_pp * ngnPerPp).toLocaleString()})`
                      : `Confirm (${selectedItem.cost_pp.toLocaleString()} PP)`}
                </Button>
              </div>
            </form>
          </div>
        )}

        {/* My Redemptions History */}
        {isAuthenticated && redemptions.length > 0 && (
          <div className="rounded-2xl border border-border bg-white/[0.03] overflow-hidden">
            <div className="p-5 border-b border-border">
              <h2 className="font-orbitron font-bold text-sm text-white">My Redemptions</h2>
            </div>
            <div className="p-5 space-y-3">
              {redemptions.map((r) => (
                <div
                  key={r.id}
                  className="rounded-xl border border-white/10 bg-black/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-white">
                        {r.reward_shop_items?.title ?? 'Digital Reward'}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase inline-flex items-center gap-1 ${
                          r.status === 'fulfilled'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : r.status === 'refunded' || r.status === 'rejected'
                              ? 'bg-rose-500/20 text-rose-300'
                              : 'bg-amber-500/20 text-amber-300'
                        }`}
                      >
                        {r.status === 'fulfilled' ? (
                          <CheckCircle2 className="w-3 h-3" />
                        ) : r.status === 'pending' ? (
                          <Clock className="w-3 h-3" />
                        ) : (
                          <XCircle className="w-3 h-3" />
                        )}
                        {r.status}
                      </span>
                    </div>
                    <p className="text-xs text-white/55">
                      Target: {r.delivery_target || 'Account'} · {r.cost_pp.toLocaleString()} PP ·{' '}
                      {formatDistanceToNow(new Date(r.created_at), { addSuffix: true })}
                    </p>
                    {r.admin_notes && <p className="text-xs text-white/60 italic">{r.admin_notes}</p>}
                  </div>

                  {r.voucher_code && (
                    <button
                      type="button"
                      onClick={() => copyCode(r.voucher_code!)}
                      className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-200 font-mono text-xs hover:bg-emerald-500/25 shrink-0"
                    >
                      <span>{r.voucher_code}</span>
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
