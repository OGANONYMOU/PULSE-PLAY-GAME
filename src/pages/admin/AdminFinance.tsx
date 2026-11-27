import React, { useEffect, useState, useCallback } from 'react';
import {
  Banknote, Trophy, AlertTriangle, Building2, Settings2,
  CheckCircle2, XCircle, Loader2, RefreshCw, RotateCcw,
} from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { callPaystackFinance, formatNairaFromKobo, nairaToKobo } from '@/lib/payments/paystack';

type FinanceTab = 'withdrawals' | 'winner_payouts' | 'disputes' | 'subaccounts' | 'settings';

export function AdminFinance(): React.ReactElement {
  const { profile } = useAuth();
  const isSuperAdmin = profile?.role === 'SUPER_ADMIN';
  const isFullAdmin = isSuperAdmin || profile?.role === 'ADMIN';

  const [tab, setTab] = useState<FinanceTab>('withdrawals');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [withdrawals, setWithdrawals] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [winnerPayouts, setWinnerPayouts] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [disputes, setDisputes] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [orders, setOrders] = useState<any[]>([]);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [subaccounts, setSubaccounts] = useState<any[]>([]);

  // Queue winner payout form
  const [winnerUsername, setWinnerUsername] = useState('');
  const [tournamentName, setTournamentName] = useState('PulsePlay Weekly Cup');
  const [prizeNgn, setPrizeNgn] = useState('2500');
  const [placement] = useState('1');

  // Create subaccount form
  const [subBizName, setSubBizName] = useState('');
  const [subBankCode, setSubBankCode] = useState('058');
  const [subAcctNo, setSubAcctNo] = useState('');
  const [subPct, setSubPct] = useState('15');

  // Super Admin finance settings form
  const [ngnPerPp, setNgnPerPp] = useState('10');
  const [convFeeBps, setConvFeeBps] = useState('200');
  const [wdFeeBps, setWdFeeBps] = useState('200');
  const [minWdNgn, setMinWdNgn] = useState('1000');
  const [kycAboveNgn, setKycAboveNgn] = useState('50000');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const sb = supabase as any;
      const [wRes, pRes, dRes, oRes, sRes, cfgRes] = await Promise.all([
        sb.from('withdrawal_requests').select('*, user_bank_accounts(bank_name, account_number, account_name)').order('created_at', { ascending: false }).limit(50),
        sb.from('tournament_payout_queue').select('*').order('created_at', { ascending: false }).limit(50),
        sb.from('payment_disputes').select('*').order('created_at', { ascending: false }).limit(50),
        sb.from('payment_orders').select('*').order('created_at', { ascending: false }).limit(30),
        sb.from('organizer_subaccounts').select('*').order('created_at', { ascending: false }).limit(30),
        sb.from('finance_settings').select('*').eq('id', 1).maybeSingle(),
      ]);
      setWithdrawals(wRes.data ?? []);
      setWinnerPayouts(pRes.data ?? []);
      setDisputes(dRes.data ?? []);
      setOrders(oRes.data ?? []);
      setSubaccounts(sRes.data ?? []);
      if (cfgRes.data) {
        setNgnPerPp(String(cfgRes.data.ngn_per_pp));
        setConvFeeBps(String(cfgRes.data.conversion_fee_bps));
        setWdFeeBps(String(cfgRes.data.withdrawal_fee_bps));
        setMinWdNgn(String(Math.round(cfgRes.data.min_withdrawal_kobo / 100)));
        setKycAboveNgn(String(Math.round(cfgRes.data.kyc_required_above_kobo / 100)));
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (isFullAdmin) loadAll();
  }, [isFullAdmin, loadAll]);

  if (!isFullAdmin) {
    return (
      <div className="p-8 text-center rounded-2xl border border-rose-500/30 bg-rose-500/10">
        <AlertTriangle className="w-10 h-10 text-rose-400 mx-auto mb-2" />
        <h1 className="font-orbitron text-lg font-bold text-white">Restricted — Admin Only</h1>
        <p className="text-sm text-white/70 mt-1">Financial approvals, payouts, and Paystack operations require ADMIN or SUPER_ADMIN privileges.</p>
      </div>
    );
  }

  const approveWithdrawal = async (id: string) => {
    setBusyId(id);
    try {
      await callPaystackFinance('approve_withdrawal', { request_id: id, notes: 'Approved via Admin Finance Console' });
      toast.success('Withdrawal approved & Paystack Transfer initiated!');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Approval failed');
    } finally { setBusyId(null); }
  };

  const rejectWithdrawal = async (id: string) => {
    setBusyId(id);
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any).rpc('admin_reject_withdrawal', {
        p_request_id: id,
        p_notes: 'Rejected via Admin Finance Console',
      });
      if (error) throw error;
      toast.success('Withdrawal rejected & NGN refunded to player wallet.');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Rejection failed');
    } finally { setBusyId(null); }
  };

  const handleQueueWinnerPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('queue_winner');
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const sb = supabase as any;
      const { data: userRow } = await sb
        .from('profiles')
        .select('id, username')
        .ilike('username', winnerUsername.replace(/^@/, '').trim())
        .maybeSingle();
      if (!userRow?.id) throw new Error(`Player @${winnerUsername} not found`);

      const { data, error } = await sb.rpc('queue_tournament_winner_payout', {
        p_tournament_id: null,
        p_tournament_name: tournamentName.trim(),
        p_winner_user_id: userRow.id,
        p_placement: Number(placement) || 1,
        p_gross_kobo: nairaToKobo(Number(prizeNgn)),
        p_payout_channel: 'wallet',
      });
      if (error) throw error;
      toast.success(`Queued prize payout ${data.reference} (Awaiting Admin Approval)`);
      setWinnerUsername('');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not queue winner payout');
    } finally { setBusyId(null); }
  };

  const approveWinnerToWallet = async (id: string) => {
    setBusyId(id);
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any).rpc('admin_decide_winner_payout', {
        p_payout_id: id,
        p_decision: 'approve_wallet',
        p_notes: 'Approved to winner NGN wallet',
      });
      if (error) throw error;
      toast.success('Winner prize approved & credited to NGN Wallet!');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Approval failed');
    } finally { setBusyId(null); }
  };

  const approveWinnerToBank = async (id: string) => {
    setBusyId(id);
    try {
      await callPaystackFinance('approve_winner_payout_bank', { payout_id: id });
      toast.success('Winner prize approved & Paystack bank transfer sent!');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Bank payout failed');
    } finally { setBusyId(null); }
  };

  const rejectWinnerPayout = async (id: string) => {
    setBusyId(id);
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any).rpc('admin_decide_winner_payout', {
        p_payout_id: id,
        p_decision: 'reject',
        p_notes: 'Rejected by admin',
      });
      if (error) throw error;
      toast.success('Winner payout rejected.');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Reject failed');
    } finally { setBusyId(null); }
  };

  const handleRefundOrder = async (reference: string) => {
    setBusyId(reference);
    try {
      await callPaystackFinance('refund_order', { reference, reason: 'Admin refund via Finance Console' });
      toast.success(`Refund issued for ${reference}`);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Refund failed');
    } finally { setBusyId(null); }
  };

  const handleCreateSubaccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('sub');
    try {
      const res = await callPaystackFinance<{ subaccount: { subaccount_code: string } }>('create_subaccount', {
        business_name: subBizName,
        bank_code: subBankCode,
        bank_name: subBankCode === '058' ? 'GTBank' : 'Nigerian Bank',
        account_number: subAcctNo,
        percentage_charge: Number(subPct),
      });
      toast.success(`Created Organizer Subaccount: ${res.subaccount.subaccount_code}`);
      setSubBizName('');
      setSubAcctNo('');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Subaccount creation failed');
    } finally { setBusyId(null); }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSuperAdmin) { toast.error('Only SUPER_ADMIN can edit Finance Settings'); return; }
    setBusyId('settings');
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any)
        .from('finance_settings')
        .update({
          ngn_per_pp: Number(ngnPerPp),
          conversion_fee_bps: Number(convFeeBps),
          withdrawal_fee_bps: Number(wdFeeBps),
          min_withdrawal_kobo: nairaToKobo(Number(minWdNgn)),
          kyc_required_above_kobo: nairaToKobo(Number(kycAboveNgn)),
          updated_by: profile?.id,
          updated_at: new Date().toISOString(),
        })
        .eq('id', 1);
      if (error) throw error;
      toast.success('Finance settings updated live!');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Update failed');
    } finally { setBusyId(null); }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-orbitron text-2xl font-black text-white">Finance &amp; Paystack Ops</h1>
          <p className="text-xs text-white/65">Approve withdrawals, tournament winner payouts, refunds, organizer splits, and economy rates.</p>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={loadAll} disabled={loading}>
          <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
        </Button>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { key: 'withdrawals',    label: `Withdrawals (${withdrawals.filter(w => w.status === 'pending_approval').length} pending)`, Icon: Banknote },
          { key: 'winner_payouts', label: `Winner Payouts (${winnerPayouts.filter(p => p.status === 'pending_approval').length} pending)`, Icon: Trophy },
          { key: 'disputes',       label: `Refunds & Disputes (${disputes.length})`, Icon: AlertTriangle },
          { key: 'subaccounts',    label: `Organizer Splits (${subaccounts.length})`, Icon: Building2 },
          { key: 'settings',       label: 'Finance Settings', Icon: Settings2 },
        ].map(({ key, label, Icon }) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key as FinanceTab)}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border ${
              tab === key ? 'bg-cyan-500 text-black border-cyan-400' : 'bg-white/5 text-white/75 border-white/10 hover:bg-white/10'
            }`}
          >
            <Icon className="w-3.5 h-3.5" /> {label}
          </button>
        ))}
      </div>

      {/* TAB 1: WITHDRAWALS */}
      {tab === 'withdrawals' && (
        <div className="rounded-2xl border border-border bg-white/[0.03] p-5 space-y-3">
          <h2 className="font-orbitron font-bold text-sm text-white">Player Withdrawal Approvals</h2>
          {withdrawals.length === 0 ? (
            <p className="text-xs text-white/60">No withdrawal requests yet.</p>
          ) : withdrawals.map((w) => (
            <div key={w.id} className="p-4 rounded-xl bg-black/30 border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-0.5 text-xs">
                <p className="font-bold text-white text-sm">{w.reference} · {formatNairaFromKobo(w.net_kobo)} net</p>
                <p className="text-white/65">
                  Gross: {formatNairaFromKobo(w.gross_kobo)} · Fee: {formatNairaFromKobo(w.fee_kobo)} · Bank: {w.user_bank_accounts?.bank_name} ({w.user_bank_accounts?.account_number} — {w.user_bank_accounts?.account_name})
                </p>
                <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-white/10 text-cyan-300">{w.status}</span>
              </div>
              {w.status === 'pending_approval' && (
                <div className="flex gap-2 shrink-0">
                  <Button size="sm" disabled={busyId === w.id} onClick={() => approveWithdrawal(w.id)} className="bg-emerald-500 hover:bg-emerald-400 text-black font-bold">
                    {busyId === w.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <><CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Approve &amp; Pay</>}
                  </Button>
                  <Button size="sm" variant="destructive" disabled={busyId === w.id} onClick={() => rejectWithdrawal(w.id)}>
                    <XCircle className="w-3.5 h-3.5 mr-1" /> Reject
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* TAB 2: TOURNAMENT WINNER PAYOUTS (MANDATORY ADMIN APPROVAL) */}
      {tab === 'winner_payouts' && (
        <div className="space-y-5">
          <form onSubmit={handleQueueWinnerPayout} className="rounded-2xl border border-border bg-white/[0.03] p-5 space-y-3">
            <h2 className="font-orbitron font-bold text-sm text-white">Queue Automated Winner Payout (Requires Admin Approval)</h2>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <Input aria-label="Winner username" value={winnerUsername} onChange={(e) => setWinnerUsername(e.target.value)} placeholder="Winner @username" required className="bg-black/40 border-white/15 text-white text-xs" />
              <Input aria-label="Tournament name" value={tournamentName} onChange={(e) => setTournamentName(e.target.value)} placeholder="Tournament Name" required className="bg-black/40 border-white/15 text-white text-xs" />
              <Input type="number" aria-label="Prize amount NGN" min={100} value={prizeNgn} onChange={(e) => setPrizeNgn(e.target.value)} placeholder="Prize (₦)" required className="bg-black/40 border-white/15 text-white text-xs" />
              <Button type="submit" disabled={busyId === 'queue_winner'} className="bg-cyan-500 hover:bg-cyan-400 text-black font-bold text-xs">
                {busyId === 'queue_winner' ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Queue Winner Prize'}
              </Button>
            </div>
          </form>

          <div className="rounded-2xl border border-border bg-white/[0.03] p-5 space-y-3">
            <h3 className="font-orbitron font-bold text-sm text-white">Winner Payout Approval Queue</h3>
            {winnerPayouts.length === 0 ? (
              <p className="text-xs text-white/60">No tournament winner payouts queued yet.</p>
            ) : winnerPayouts.map((p) => (
              <div key={p.id} className="p-4 rounded-xl bg-black/30 border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5 text-xs">
                  <p className="font-bold text-white text-sm">{p.reference} · #{p.placement} {p.tournament_name}</p>
                  <p className="text-white/65">Prize: {formatNairaFromKobo(p.net_kobo)} · Channel: {p.payout_channel} · Status: <strong className="text-amber-300 uppercase">{p.status}</strong></p>
                </div>
                {p.status === 'pending_approval' && (
                  <div className="flex flex-wrap gap-2 shrink-0">
                    <Button size="sm" disabled={busyId === p.id} onClick={() => approveWinnerToWallet(p.id)} className="bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-xs">
                      Approve → Wallet
                    </Button>
                    <Button size="sm" disabled={busyId === p.id} onClick={() => approveWinnerToBank(p.id)} className="bg-cyan-500 hover:bg-cyan-400 text-black font-bold text-xs">
                      Approve → Bank
                    </Button>
                    <Button size="sm" variant="destructive" disabled={busyId === p.id} onClick={() => rejectWinnerPayout(p.id)} className="text-xs">
                      Reject
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: REFUNDS & DISPUTES */}
      {tab === 'disputes' && (
        <div className="space-y-5">
          <div className="rounded-2xl border border-border bg-white/[0.03] p-5 space-y-3">
            <h2 className="font-orbitron font-bold text-sm text-white">Chargebacks &amp; Disputes (Auto-Frozen)</h2>
            {disputes.length === 0 ? (
              <p className="text-xs text-white/60">No chargebacks or payment disputes.</p>
            ) : disputes.map((d) => (
              <div key={d.id} className="p-3 rounded-xl bg-black/30 border border-rose-500/30 flex items-center justify-between text-xs">
                <div>
                  <p className="font-bold text-white">{d.dispute_id} ({d.reference || 'N/A'})</p>
                  <p className="text-white/65">Frozen: {formatNairaFromKobo(d.frozen_kobo)} · Reason: {d.reason}</p>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 uppercase font-bold text-[10px]">{d.status}</span>
              </div>
            ))}
          </div>

          <div className="rounded-2xl border border-border bg-white/[0.03] p-5 space-y-3">
            <h3 className="font-orbitron font-bold text-sm text-white">Recent Paystack Orders (Refundable)</h3>
            {orders.length === 0 ? (
              <p className="text-xs text-white/60">No Paystack orders recorded yet.</p>
            ) : orders.map((o) => (
              <div key={o.id} className="p-3 rounded-xl bg-black/30 border border-white/10 flex items-center justify-between gap-2 text-xs">
                <div>
                  <p className="font-bold text-white">{o.reference} ({o.purpose})</p>
                  <p className="text-white/65">{formatNairaFromKobo(o.amount_kobo)} · {o.mode} · {o.status}</p>
                </div>
                {o.status === 'succeeded' && (
                  <Button size="sm" variant="outline" disabled={busyId === o.reference} onClick={() => handleRefundOrder(o.reference)}>
                    <RotateCcw className="w-3.5 h-3.5 mr-1" /> Refund
                  </Button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 4: ORGANIZER SUBACCOUNTS */}
      {tab === 'subaccounts' && (
        <div className="space-y-5">
          <form onSubmit={handleCreateSubaccount} className="rounded-2xl border border-border bg-white/[0.03] p-5 space-y-3">
            <h2 className="font-orbitron font-bold text-sm text-white">Create Organizer Split Subaccount</h2>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <Input aria-label="Organizer business name" value={subBizName} onChange={(e) => setSubBizName(e.target.value)} placeholder="Organizer Business Name" required className="bg-black/40 border-white/15 text-white text-xs" />
              <Input aria-label="Bank code" value={subBankCode} onChange={(e) => setSubBankCode(e.target.value)} placeholder="Bank Code (e.g. 058)" required className="bg-black/40 border-white/15 text-white text-xs" />
              <Input aria-label="Account number" value={subAcctNo} onChange={(e) => setSubAcctNo(e.target.value.replace(/\D/g, '').slice(0, 10))} placeholder="10-digit Account" required minLength={10} maxLength={10} className="bg-black/40 border-white/15 text-white text-xs" />
              <div className="flex gap-2">
                <Input type="number" aria-label="Platform split percentage" min={0} max={50} value={subPct} onChange={(e) => setSubPct(e.target.value)} className="bg-black/40 border-white/15 text-white text-xs w-20" />
                <Button type="submit" disabled={busyId === 'sub'} className="bg-cyan-500 hover:bg-cyan-400 text-black font-bold text-xs flex-1">
                  Create
                </Button>
              </div>
            </div>
          </form>

          <div className="rounded-2xl border border-border bg-white/[0.03] p-5 space-y-2">
            {subaccounts.map((s) => (
              <div key={s.id} className="p-3 rounded-xl bg-black/30 border border-white/10 flex items-center justify-between text-xs">
                <div>
                  <p className="font-bold text-white">{s.business_name} · <span className="text-cyan-300 font-mono">{s.subaccount_code}</span></p>
                  <p className="text-white/65">Account: {s.account_number} ({s.bank_name}) · Platform Split: {s.percentage_charge}%</p>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 uppercase text-[10px] font-bold">{s.status}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 5: SUPER ADMIN FINANCE SETTINGS */}
      {tab === 'settings' && (
        <form onSubmit={handleSaveSettings} className="rounded-2xl border border-border bg-white/[0.03] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-orbitron font-bold text-sm text-white">Economy &amp; Fee Controls</h2>
            <span className="text-xs text-purple-300 font-semibold">
              {isSuperAdmin ? 'SUPER_ADMIN Editable' : 'Read-Only (SUPER_ADMIN Only)'}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="text-xs text-white/70 block mb-1">NGN per 1 PP (₦)</label>
              <Input type="number" step="0.5" min={1} disabled={!isSuperAdmin} value={ngnPerPp} onChange={(e) => setNgnPerPp(e.target.value)} className="bg-black/40 border-white/15 text-white" />
            </div>
            <div>
              <label className="text-xs text-white/70 block mb-1">Conversion Fee (bps, 200 = 2%)</label>
              <Input type="number" min={0} max={2500} disabled={!isSuperAdmin} value={convFeeBps} onChange={(e) => setConvFeeBps(e.target.value)} className="bg-black/40 border-white/15 text-white" />
            </div>
            <div>
              <label className="text-xs text-white/70 block mb-1">Withdrawal Fee (bps, 200 = 2%)</label>
              <Input type="number" min={0} max={2500} disabled={!isSuperAdmin} value={wdFeeBps} onChange={(e) => setWdFeeBps(e.target.value)} className="bg-black/40 border-white/15 text-white" />
            </div>
            <div>
              <label className="text-xs text-white/70 block mb-1">Min Withdrawal (₦)</label>
              <Input type="number" min={100} disabled={!isSuperAdmin} value={minWdNgn} onChange={(e) => setMinWdNgn(e.target.value)} className="bg-black/40 border-white/15 text-white" />
            </div>
            <div>
              <label className="text-xs text-white/70 block mb-1">KYC Required Above (₦)</label>
              <Input type="number" min={0} disabled={!isSuperAdmin} value={kycAboveNgn} onChange={(e) => setKycAboveNgn(e.target.value)} className="bg-black/40 border-white/15 text-white" />
            </div>
          </div>
          {isSuperAdmin && (
            <Button type="submit" disabled={busyId === 'settings'} className="bg-purple-500 hover:bg-purple-400 text-white font-bold">
              {busyId === 'settings' ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : null}
              Save Finance Settings
            </Button>
          )}
        </form>
      )}
    </div>
  );
}
