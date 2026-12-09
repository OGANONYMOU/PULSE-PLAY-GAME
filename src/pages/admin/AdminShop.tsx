import React, { useEffect, useState, useCallback } from 'react';
import { Gift, CheckCircle2, XCircle, Loader2, RefreshCw } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

interface AdminRedemptionRow {
  id: string;
  cost_pp: number;
  delivery_target: string;
  status: string;
  voucher_code: string | null;
  admin_notes: string | null;
  created_at: string;
  profiles?: { username: string } | null;
  reward_shop_items?: { title: string; game_tag: string } | null;
}

export function AdminShop(): React.ReactElement {
  const { profile } = useAuth();
  const isFullAdmin = profile?.role === 'ADMIN' || profile?.role === 'SUPER_ADMIN';
  const [rows, setRows] = useState<AdminRedemptionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [voucherById, setVoucherById] = useState<Record<string, string>>({});
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from('reward_redemptions')
        .select('id, cost_pp, delivery_target, status, voucher_code, admin_notes, created_at, profiles!reward_redemptions_user_id_fkey(username), reward_shop_items(title, game_tag)')
        .order('created_at', { ascending: false })
        .limit(50);

      if (error) throw error;
      setRows((data as AdminRedemptionRow[]) ?? []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load shop queue');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isFullAdmin) loadQueue();
  }, [isFullAdmin, loadQueue]);

  if (!isFullAdmin) {
    return (
      <div className="p-8 text-center text-sm text-white/60">
        Access Restricted — Reward Shop fulfillment requires Admin or Super Admin access.
      </div>
    );
  }

  const handleAction = async (id: string, action: 'fulfill' | 'reject') => {
    setBusyId(id);
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any).rpc('fulfill_reward_redemption', {
        p_redemption_id: id,
        p_action: action,
        p_voucher_code: action === 'fulfill' ? (voucherById[id] ?? null) : null,
        p_admin_notes: notesById[id] ?? null,
      });
      if (error) throw error;
      toast.success(action === 'fulfill' ? 'Redemption fulfilled!' : 'Redemption rejected & PulsePoints refunded.');
      await loadQueue();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setBusyId(null);
    }
  };

  const pendingCount = rows.filter((r) => r.status === 'pending').length;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h1 className="font-orbitron text-2xl font-bold text-white flex items-center gap-2">
            <Gift className="w-6 h-6 text-cyan-400" /> Reward Shop Fulfillment
          </h1>
          <p className="text-sm text-white/60 mt-1">
            Approve digital voucher deliveries or reject &amp; atomically refund PulsePoints ({pendingCount} pending).
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={loadQueue} disabled={loading}>
          <RefreshCw className={`w-4 h-4 mr-1.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </Button>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => <div key={i} className="h-24 rounded-2xl bg-white/5 animate-pulse" />)}
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-2xl border border-border bg-white/5 p-10 text-center text-sm text-white/60">
          No reward redemptions yet.
        </div>
      ) : (
        <div className="space-y-3">
          {rows.map((row) => (
            <div
              key={row.id}
              className="rounded-2xl border border-border bg-white/[0.03] p-5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-bold text-white text-sm">
                    {row.reward_shop_items?.title ?? 'Reward'}
                  </span>
                  <span className="text-xs text-white/50 ml-2">
                    by @{row.profiles?.username ?? 'player'} · {row.cost_pp.toLocaleString()} PP
                  </span>
                </div>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase ${
                    row.status === 'pending'
                      ? 'bg-amber-500/20 text-amber-300'
                      : row.status === 'fulfilled'
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-rose-500/20 text-rose-300'
                  }`}
                >
                  {row.status}
                </span>
              </div>

              <p className="text-xs text-cyan-200">
                Delivery target: <strong>{row.delivery_target || 'Account'}</strong> ·{' '}
                <span className="text-white/50">
                  {formatDistanceToNow(new Date(row.created_at), { addSuffix: true })}
                </span>
              </p>

              {row.status === 'pending' ? (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 pt-2">
                  <Input
                    value={voucherById[row.id] ?? ''}
                    onChange={(e) => setVoucherById((m) => ({ ...m, [row.id]: e.target.value }))}
                    placeholder="Voucher / Top-up Reference Code"
                    className="bg-black/40 border-border text-white text-xs"
                  />
                  <Input
                    value={notesById[row.id] ?? ''}
                    onChange={(e) => setNotesById((m) => ({ ...m, [row.id]: e.target.value }))}
                    placeholder="Admin note (optional)"
                    className="bg-black/40 border-border text-white text-xs"
                  />
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      disabled={busyId === row.id}
                      onClick={() => handleAction(row.id, 'fulfill')}
                      className="bg-emerald-500 hover:bg-emerald-400 text-black font-bold flex-1"
                    >
                      {busyId === row.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <><CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Fulfill</>}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busyId === row.id}
                      onClick={() => handleAction(row.id, 'reject')}
                      className="border-rose-500/40 text-rose-300 hover:bg-rose-500/10 flex-1"
                    >
                      <XCircle className="w-3.5 h-3.5 mr-1" /> Refund
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="text-xs text-white/60">
                  {row.voucher_code && <span className="font-mono text-emerald-300 mr-3">Code: {row.voucher_code}</span>}
                  {row.admin_notes && <span>Note: {row.admin_notes}</span>}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
