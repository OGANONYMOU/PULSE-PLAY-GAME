import React, { useEffect, useState, useCallback } from 'react';
import {
  ArrowLeftRight, Send, Building2, Landmark, ShieldCheck, Crown,
  Loader2, Copy, CheckCircle2, CreditCard, RefreshCw,
} from 'lucide-react';
import { toast } from 'sonner';
import { supabaseUntyped } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  callPaystackFinance,
  formatNairaFromKobo,
  initializePaystackNgnDeposit,
  initializePaystackSubscription,
  nairaToKobo,
} from '@/lib/payments/paystack';

export interface FinanceSettings {
  ngn_per_pp: number;
  conversion_fee_bps: number;
  withdrawal_fee_bps: number;
  min_withdrawal_kobo: number;
  kyc_required_above_kobo: number;
  organizer_default_split_pct: number;
  transfers_enabled: boolean;
}

interface BankOption { name: string; code: string }
interface SavedBank {
  id: string;
  bank_code: string;
  bank_name: string;
  account_number: string;
  account_name: string;
  recipient_code: string | null;
}
interface VirtualAccount {
  bank_name: string;
  account_number: string;
  account_name: string;
  mode: string;
  status: string;
}
interface KycRecord {
  id_type: string;
  id_last4: string;
  full_name: string;
  status: string;
}
interface WithdrawalRow {
  id: string;
  gross_kobo: number;
  fee_kobo: number;
  net_kobo: number;
  status: string;
  reference: string;
  created_at: string;
}
interface SubscriptionRow {
  id: string;
  plan_slug: string;
  plan_name: string;
  status: string;
  next_payment_date: string | null;
}

interface Props {
  userId: string;
  ngnBalanceKobo: number;
  ppBuckets: { credits: number; entryTokens: number; prize: number };
  onUpdated: () => Promise<void> | void;
}

type TabKey = 'fund' | 'convert' | 'transfer' | 'withdraw' | 'plans';
type PaystackMode = 'test' | 'live' | 'unconfigured';

const kycLabel = 'flex flex-col gap-1.5 text-[11px] font-semibold text-white/70';
const kycField = 'h-11 w-full rounded-lg bg-black/40 border border-white/15 px-3 text-sm text-white';

const TABS: { key: TabKey; label: string; Icon: React.ComponentType<{ className?: string }> }[] = [
  { key: 'fund',     label: 'NGN & Virtual Account', Icon: Landmark },
  { key: 'convert',  label: 'Convert NGN ↔ PP',      Icon: ArrowLeftRight },
  { key: 'transfer', label: 'P2P Transfer',          Icon: Send },
  { key: 'withdraw', label: 'Withdraw',              Icon: Building2 },
  { key: 'plans',    label: 'VIP / Pro',             Icon: Crown },
];

export function FinanceSuiteTabs({ userId, ngnBalanceKobo, ppBuckets, onUpdated }: Props): React.ReactElement {
  const [tab, setTab] = useState<TabKey>('fund');
  const [settings, setSettings] = useState<FinanceSettings>({
    ngn_per_pp: 10,
    conversion_fee_bps: 200,
    withdrawal_fee_bps: 200,
    min_withdrawal_kobo: 100000,
    kyc_required_above_kobo: 5000000,
    organizer_default_split_pct: 15,
    transfers_enabled: true,
  });
  const [banks, setBanks] = useState<BankOption[]>([]);
  const [paystackMode, setPaystackMode] = useState<PaystackMode>('unconfigured');
  const [savedBanks, setSavedBanks] = useState<SavedBank[]>([]);
  const [dva, setDva] = useState<VirtualAccount | null>(null);
  const [kyc, setKyc] = useState<KycRecord | null>(null);
  const [withdrawals, setWithdrawals] = useState<WithdrawalRow[]>([]);
  const [subs, setSubs] = useState<SubscriptionRow[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  // Form states
  const [depositNgn, setDepositNgn] = useState('2000');
  const [convDir, setConvDir] = useState<'ngn_to_pp' | 'pp_to_ngn'>('ngn_to_pp');
  const [convAmount, setConvAmount] = useState('1000');
  const [convBucket, setConvBucket] = useState<'credits' | 'entry_tokens' | 'prize'>('credits');

  const [p2pAsset, setP2pAsset] = useState<'ngn' | 'pp'>('ngn');
  const [p2pRecipient, setP2pRecipient] = useState('');
  const [p2pAmount, setP2pAmount] = useState('500');
  const [p2pNote, setP2pNote] = useState('');

  const [bankCode, setBankCode] = useState('058');
  const [acctNumber, setAcctNumber] = useState('');
  const [selectedBankId, setSelectedBankId] = useState('');
  const [withdrawNgn, setWithdrawNgn] = useState('1000');

  const [kycBank, setKycBank] = useState('058');
  const [kycAccount, setKycAccount] = useState('');
  const [kycNumber, setKycNumber] = useState('');
  const [kycName, setKycName] = useState('');

  const displayedDva = dva?.mode === paystackMode ? dva : null;

  const loadFinanceData = useCallback(async () => {
    const sb = supabaseUntyped;
    const [cfgRes, bankRes, dvaRes, kycRes, wdRes, subRes] = await Promise.all([
      sb.from('finance_settings').select('*').eq('id', 1).maybeSingle(),
      sb.from('user_bank_accounts').select('*').eq('user_id', userId).order('created_at', { ascending: false }),
      sb.from('user_virtual_accounts').select('*').eq('user_id', userId).maybeSingle(),
      sb.from('user_kyc_verifications').select('*').eq('user_id', userId).maybeSingle(),
      sb.from('withdrawal_requests').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(10),
      sb.from('user_subscriptions').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(5),
    ]);

    if (cfgRes.data) setSettings(cfgRes.data as FinanceSettings);
    const bList = (bankRes.data as SavedBank[]) ?? [];
    setSavedBanks(bList);
    if (bList.length > 0 && !selectedBankId) setSelectedBankId(bList[0].id);
    setDva((dvaRes.data as VirtualAccount) ?? null);
    setKyc((kycRes.data as KycRecord) ?? null);
    setWithdrawals((wdRes.data as WithdrawalRow[]) ?? []);
    setSubs((subRes.data as SubscriptionRow[]) ?? []);
  }, [userId, selectedBankId]);

  useEffect(() => {
    loadFinanceData();
    callPaystackFinance<{ banks: BankOption[]; mode: 'test' | 'live' }>('list_banks')
      .then((r) => {
        setPaystackMode(r.mode);
        if (Array.isArray(r.banks) && r.banks.length > 0) {
          const seen = new Set<string>();
          const unique = r.banks.filter((b) => {
            if (seen.has(b.code)) return false;
            seen.add(b.code);
            return true;
          });
          setBanks(unique);
        }
      })
      .catch(() => {
        setPaystackMode('unconfigured');
        setBanks([
          { name: 'GTBank', code: '058' },
          { name: 'Access Bank', code: '044' },
          { name: 'First Bank of Nigeria', code: '011' },
          { name: 'Zenith Bank', code: '057' },
          { name: 'UBA', code: '033' },
          { name: 'Kuda Bank', code: '50211' },
          { name: 'OPay', code: '999992' },
        ]);
      });
  }, [loadFinanceData]);

  // Handlers
  const handleFundNgn = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(depositNgn);
    if (!Number.isFinite(amt) || amt < 100) { toast.error('Minimum deposit is ₦100'); return; }
    setBusy('fund');
    try {
      const res = await initializePaystackNgnDeposit(amt);
      toast.success(`Paystack checkout ready (${res.reference}) — opening checkout...`);
      window.location.assign(res.authorization_url);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Deposit failed');
    } finally {
      setBusy(null);
    }
  };

  const handleCreateDva = async () => {
    setBusy('dva');
    try {
      const res = await callPaystackFinance<{ virtual_account: VirtualAccount }>('create_dva');
      setDva(res.virtual_account);
      toast.success('Dedicated Virtual Account created!');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not create virtual account');
    } finally {
      setBusy(null);
    }
  };


  const handleSubmitKyc = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('kyc');
    try {
      const res = await callPaystackFinance<{ kyc: KycRecord }>('submit_kyc', {
        id_number: kycNumber,
        bank_code: kycBank,
        account_number: kycAccount,
        full_name: kycName,
      });
      setKyc(res.kyc);
      setKycNumber('');
      toast.success(res.kyc.status === 'verified' ? 'Identity verified!' : 'Checking your identity…');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'KYC submission failed');
    } finally {
      setBusy(null);
    }
  };

  // The result arrives by webhook: look every 2s for up to 2 minutes.
  useEffect(() => {
    if (kyc?.status !== 'pending') return;
    let tries = 0;
    const timer = window.setInterval(async () => {
      if (++tries >= 60) window.clearInterval(timer);
      const { data } = await supabaseUntyped
        .from('user_kyc_verifications').select('*').eq('user_id', userId).maybeSingle();
      const next = data as KycRecord | null;
      if (!next || next.status === 'pending') return;
      setKyc(next);
      if (next.status === 'verified') toast.success('Identity verified!');
      else toast.error('We could not verify those details. Check them and try again.');
    }, 2000);
    return () => window.clearInterval(timer);
  }, [kyc?.status, userId]);

  const getErrMsg = (err: unknown, fallback: string): string => {
    if (err instanceof Error && err.message) return err.message;
    if (err && typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string') {
      return (err as { message: string }).message;
    }
    return fallback;
  };

  const handleConvert = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Number(convAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error('Enter a valid amount to convert.');
      return;
    }
    if (convDir === 'ngn_to_pp') {
      const kobo = nairaToKobo(amt);
      if (kobo < 10000) {
        toast.error('Minimum conversion is ₦100.');
        return;
      }
      if (kobo > ngnBalanceKobo) {
        toast.error(`Insufficient NGN wallet balance (available: ${formatNairaFromKobo(ngnBalanceKobo)}).`);
        return;
      }
    } else {
      const pp = Math.round(amt);
      const availPp = convBucket === 'prize' ? ppBuckets.prize : ppBuckets.credits;
      if (pp < 10) {
        toast.error('Minimum conversion is 10 PP.');
        return;
      }
      if (pp > availPp) {
        toast.error(`Insufficient ${convBucket === 'prize' ? 'Prize' : 'Credits'} balance (available: ${availPp.toLocaleString()} PP).`);
        return;
      }
    }
    setBusy('convert');
    try {
      const sb = supabaseUntyped;
      if (convDir === 'ngn_to_pp') {
        const kobo = nairaToKobo(amt);
        const target = convBucket === 'entry_tokens' ? 'entry_tokens' : 'credits';
        const { data, error } = await sb.rpc('convert_ngn_to_pp', { p_amount_kobo: kobo, p_target_bucket: target });
        if (error) throw error;
        toast.success(`Converted ₦${amt.toLocaleString()} → ${data.pp_credited} PP!`);
      } else {
        const pp = Math.round(amt);
        const src = convBucket === 'prize' ? 'prize' : 'credits';
        const { data, error } = await sb.rpc('convert_pp_to_ngn', { p_amount_pp: pp, p_source_bucket: src });
        if (error) throw error;
        toast.success(`Converted ${pp} PP → ${formatNairaFromKobo(data.net_kobo)}!`);
      }
      window.dispatchEvent(new Event('pulseplay:wallet-updated'));
      await Promise.all([loadFinanceData(), onUpdated()]);
    } catch (err) {
      toast.error(getErrMsg(err, 'Conversion failed'));
    } finally {
      setBusy(null);
    }
  };

  const handleP2PTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('transfer');
    try {
      const sb = supabaseUntyped;
      if (p2pAsset === 'ngn') {
        const { data, error } = await sb.rpc('internal_transfer_ngn', {
          p_recipient_username: p2pRecipient.replace(/^@/, '').trim(),
          p_amount_kobo: nairaToKobo(Number(p2pAmount)),
          p_note: p2pNote,
        });
        if (error) throw error;
        toast.success(`Sent ${formatNairaFromKobo(data.amount_kobo)} to @${data.recipient}!`);
      } else {
        const { data, error } = await sb.rpc('internal_transfer_pp', {
          p_recipient_username: p2pRecipient.replace(/^@/, '').trim(),
          p_amount_pp: Math.round(Number(p2pAmount)),
          p_note: p2pNote,
        });
        if (error) throw error;
        toast.success(`Sent ${data.amount_pp} PP to @${data.recipient}!`);
      }
      setP2pNote('');
      window.dispatchEvent(new Event('pulseplay:wallet-updated'));
      await Promise.all([loadFinanceData(), onUpdated()]);
    } catch (err) {
      toast.error(getErrMsg(err, 'Transfer failed'));
    } finally {
      setBusy(null);
    }
  };

  const handleLinkBank = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('bank');
    try {
      const bankObj = banks.find((b) => b.code === bankCode);
      const res = await callPaystackFinance<{ bank_account: SavedBank }>('resolve_bank', {
        bank_code: bankCode,
        bank_name: bankObj?.name ?? 'Nigerian Bank',
        account_number: acctNumber,
      });
      toast.success(`Verified & saved: ${res.bank_account.account_name}`);
      setAcctNumber('');
      setSelectedBankId(res.bank_account.id);
      await loadFinanceData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Bank verification failed');
    } finally {
      setBusy(null);
    }
  };

  const handleWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBankId) { toast.error('Link a bank account first'); return; }
    const kobo = nairaToKobo(Number(withdrawNgn));
    if (!Number.isFinite(kobo) || kobo < settings.min_withdrawal_kobo) {
      toast.error(`Minimum withdrawal is ${formatNairaFromKobo(settings.min_withdrawal_kobo)}.`);
      return;
    }
    if (kobo > ngnBalanceKobo) {
      toast.error(`Insufficient NGN wallet balance (available: ${formatNairaFromKobo(ngnBalanceKobo)}).`);
      return;
    }
    setBusy('withdraw');
    try {
      const { data, error } = await supabaseUntyped.rpc('request_withdrawal', {
        p_bank_account_id: selectedBankId,
        p_amount_kobo: kobo,
      });
      if (error) throw error;
      toast.success(`Withdrawal ${data.reference} submitted for Admin approval!`);
      await Promise.all([loadFinanceData(), onUpdated()]);
    } catch (err) {
      toast.error(getErrMsg(err, 'Withdrawal failed'));
    } finally {
      setBusy(null);
    }
  };

  const handleSubscribe = async (planSlug: 'vip_monthly' | 'organizer_pro_monthly') => {
    setBusy(planSlug);
    try {
      const res = await initializePaystackSubscription(planSlug);
      toast.success(`Opening Paystack checkout (${res.reference})...`);
      window.location.assign(res.authorization_url);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Subscription failed');
    } finally {
      setBusy(null);
    }
  };

  const feePct = (settings.conversion_fee_bps / 100).toFixed(1);
  const wdFeePct = (settings.withdrawal_fee_bps / 100).toFixed(1);

  return (
    <div className="rounded-2xl bg-white/5 border border-border overflow-hidden mb-6">
      {/* Tab Bar */}
      <div className="flex flex-wrap gap-1.5 p-3 border-b border-border bg-black/20" role="tablist" aria-label="Wallet actions">
        {TABS.map(({ key, label, Icon }) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
              tab === key
                ? 'bg-cyan-500 text-black'
                : 'bg-white/5 text-white/75 hover:bg-white/10'
            }`}
          >
            <Icon className="w-3.5 h-3.5" /> {label}
          </button>
        ))}
      </div>

      <div className="p-5 sm:p-6">
        {/* TAB 1: NGN DEPOSIT + VIRTUAL ACCOUNT (DVA) + KYC */}
        {tab === 'fund' && (
          <div className="space-y-6">
            {/* NGN Paystack Checkout Deposit */}
            <form onSubmit={handleFundNgn} className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-orbitron font-bold text-sm text-white flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-cyan-400" /> Fund NGN Cash Wallet (Paystack)
                </h2>
                <span className="text-[11px] font-semibold text-amber-300">
                  {paystackMode === 'live' ? 'LIVE NGN' : 'PAYMENTS UNAVAILABLE'}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {['500', '1000', '2500', '5000', '10000'].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setDepositNgn(amt)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${
                      depositNgn === amt
                        ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                        : 'bg-white/5 border-white/10 text-white/75 hover:bg-white/10'
                    }`}
                  >
                    ₦{Number(amt).toLocaleString()}
                  </button>
                ))}
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <Input
                  type="number"
                  min={100}
                  max={5000000}
                  aria-label="Deposit amount in Naira"
                  value={depositNgn}
                  onChange={(e) => setDepositNgn(e.target.value)}
                  placeholder="Enter NGN amount"
                  className="bg-black/40 border-white/15 text-white"
                />
                <Button type="submit" disabled={busy === 'fund' || paystackMode === 'unconfigured'} className="bg-cyan-500 hover:bg-cyan-400 text-black font-bold shrink-0">
                  {busy === 'fund' ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Fund via Paystack'}
                </Button>
              </div>
            </form>

            {/* Dedicated Virtual Account (DVA) */}
            <div className="pt-5 border-t border-white/10 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-orbitron font-bold text-sm text-white flex items-center gap-2">
                  <Landmark className="w-4 h-4 text-emerald-400" /> Dedicated Virtual Account (Bank Transfer)
                </h3>
                {displayedDva && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/20 text-emerald-300 uppercase">
                    {displayedDva.status} ({displayedDva.mode})
                  </span>
                )}
              </div>
              {displayedDva ? (
                <div className="rounded-xl bg-black/40 border border-emerald-500/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-xs text-white/70">{displayedDva.bank_name}</p>
                    <p className="font-orbitron text-xl font-black text-emerald-300 tracking-wider">{displayedDva.account_number}</p>
                    <p className="text-xs text-white/75">{displayedDva.account_name}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => { navigator.clipboard.writeText(displayedDva.account_number); toast.success('Account number copied!'); }}
                    >
                      <Copy className="w-3.5 h-3.5 mr-1" /> Copy
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl bg-white/[0.03] border border-white/10 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <p className="text-xs text-white/70">
                    Get your personal Nigerian bank account number powered by Paystack DVA for instant bank-transfer deposits.
                  </p>
                  <Button type="button" size="sm" disabled={busy === 'dva' || paystackMode === 'unconfigured'} onClick={handleCreateDva} className="bg-emerald-500 hover:bg-emerald-400 text-black font-bold shrink-0">
                    {busy === 'dva' ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Generate Virtual Account'}
                  </Button>
                </div>
              )}
            </div>

            {/* KYC Verification */}
            <div className="pt-5 border-t border-white/10 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-orbitron font-bold text-sm text-white flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-purple-400" /> KYC Identity Verification (BVN)
                </h3>
                {kyc && (
                  <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold uppercase ${kyc.status === 'verified' ? 'bg-emerald-500/20 text-emerald-300' : kyc.status === 'rejected' ? 'bg-rose-500/20 text-rose-300' : 'bg-amber-500/20 text-amber-300'}`}>
                    {kyc.status}
                  </span>
                )}
              </div>
              {kyc?.status === 'verified' ? (
                <p className="text-xs text-emerald-300 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" /> Verified {kyc.id_type.toUpperCase()} ending in ****{kyc.id_last4} ({kyc.full_name}). High-value withdrawals unlocked.
                </p>
              ) : (
                <form onSubmit={handleSubmitKyc} className="rounded-xl border border-white/10 bg-black/20 p-4 space-y-4">
                  <p className="text-xs text-white/60">
                    Use the bank account linked to your BVN. We check it with Paystack, usually within seconds.
                  </p>
                  {kyc?.status === 'rejected' && (
                    <p role="alert" className="text-xs text-rose-300">
                      We could not verify those details. Check your name, account number and BVN, then try again.
                    </p>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className={kycLabel}>
                      Bank
                      <select value={kycBank} onChange={(e) => setKycBank(e.target.value)} className={kycField}>
                        {banks.map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}
                      </select>
                    </label>
                    <label className={kycLabel}>
                      Account number
                      <Input
                        value={kycAccount}
                        onChange={(e) => setKycAccount(e.target.value.replace(/\D/g, '').slice(0, 10))}
                        placeholder="10 digits"
                        inputMode="numeric"
                        autoComplete="off"
                        required
                        minLength={10}
                        className={kycField}
                      />
                    </label>
                    <label className={kycLabel}>
                      Full name, as on your bank account
                      <Input
                        value={kycName}
                        onChange={(e) => setKycName(e.target.value)}
                        placeholder="First and last name"
                        autoComplete="name"
                        required
                        className={kycField}
                      />
                    </label>
                    <label className={kycLabel}>
                      BVN
                      <Input
                        value={kycNumber}
                        onChange={(e) => setKycNumber(e.target.value.replace(/\D/g, '').slice(0, 11))}
                        placeholder="11 digits"
                        inputMode="numeric"
                        autoComplete="off"
                        required
                        minLength={11}
                        className={kycField}
                      />
                    </label>
                  </div>
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <span className="text-[11px] text-white/60 flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      We keep only the last 4 digits of your BVN.
                    </span>
                    <Button type="submit" disabled={busy === 'kyc'} className="h-11 bg-purple-600 hover:bg-purple-500 text-white font-bold text-xs sm:px-8">
                      {busy === 'kyc'
                        ? <><Loader2 className="w-4 h-4 mr-1.5 animate-spin" /> Checking…</>
                        : 'Verify identity'}
                    </Button>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: CONVERT NGN <-> PP */}
        {tab === 'convert' && (
          <form onSubmit={handleConvert} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-orbitron font-bold text-sm text-white">Convert Money (NGN) ↔ PulsePoints (PP)</h2>
              <span className="text-xs text-cyan-300 font-semibold">
                Rate: ₦{settings.ngn_per_pp} = 1 PP · Fee: {feePct}%
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => { setConvDir('ngn_to_pp'); setConvBucket('credits'); setConvAmount('1000'); }}
                className={`p-3 rounded-xl text-xs font-bold border ${convDir === 'ngn_to_pp' ? 'bg-cyan-500/20 border-cyan-400 text-white' : 'bg-white/5 border-white/10 text-white/70'}`}
              >
                NGN Cash → PulsePoints
              </button>
              <button
                type="button"
                onClick={() => { setConvDir('pp_to_ngn'); setConvBucket('credits'); setConvAmount('50'); }}
                className={`p-3 rounded-xl text-xs font-bold border ${convDir === 'pp_to_ngn' ? 'bg-cyan-500/20 border-cyan-400 text-white' : 'bg-white/5 border-white/10 text-white/70'}`}
              >
                PulsePoints → NGN Cash
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-white/70 block mb-1">
                  {convDir === 'ngn_to_pp' ? `Amount in NGN (Avail: ${formatNairaFromKobo(ngnBalanceKobo)})` : `Amount in PP (Credits: ${ppBuckets.credits}, Prize: ${ppBuckets.prize})`}
                </label>
                <Input
                  type="number"
                  min={convDir === 'ngn_to_pp' ? 100 : 10}
                  value={convAmount}
                  onChange={(e) => setConvAmount(e.target.value)}
                  required
                  className="bg-black/40 border-white/15 text-white"
                />
              </div>
              <div>
                <label className="text-xs text-white/70 block mb-1">
                  {convDir === 'ngn_to_pp' ? 'Target PP Bucket' : 'Source PP Bucket'}
                </label>
                <select
                  aria-label="PulsePoints bucket"
                  value={convBucket}
                  onChange={(e) => setConvBucket(e.target.value as 'credits' | 'entry_tokens' | 'prize')}
                  className="w-full h-10 rounded-md bg-black/40 border border-white/15 px-3 text-sm text-white"
                >
                  {convDir === 'ngn_to_pp' ? (
                    <>
                      <option value="credits">Credits (Shop &amp; P2P)</option>
                      <option value="entry_tokens">Entry Tokens (Tournaments)</option>
                    </>
                  ) : (
                    <>
                      <option value="credits">Credits ({ppBuckets.credits} PP)</option>
                      <option value="prize">Prize Balance ({ppBuckets.prize} PP)</option>
                    </>
                  )}
                </select>
              </div>
            </div>

            <div className="rounded-xl bg-black/30 border border-white/10 p-3 text-xs text-white/75">
              {convDir === 'ngn_to_pp' ? (
                <>Estimated output: <strong className="text-cyan-300">{Math.floor((Number(convAmount || 0) * (1 - settings.conversion_fee_bps / 10000)) / settings.ngn_per_pp).toLocaleString()} PP</strong> (after {feePct}% fee)</>
              ) : (
                <>Estimated output: <strong className="text-emerald-300">₦{(Number(convAmount || 0) * settings.ngn_per_pp * (1 - settings.conversion_fee_bps / 10000)).toLocaleString('en-NG', { maximumFractionDigits: 2 })}</strong> (after {feePct}% fee)</>
              )}
            </div>

            <Button type="submit" disabled={busy === 'convert'} className="bg-cyan-500 hover:bg-cyan-400 text-black font-bold">
              {busy === 'convert' ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : <RefreshCw className="w-4 h-4 mr-1.5" />}
              Convert Now
            </Button>
          </form>
        )}

        {/* TAB 3: INTERNAL P2P TRANSFERS (NGN & PP) */}
        {tab === 'transfer' && (
          <form onSubmit={handleP2PTransfer} className="space-y-4">
            <h2 className="font-orbitron font-bold text-sm text-white">Internal Player-to-Player Transfer</h2>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => { setP2pAsset('ngn'); setP2pAmount('500'); }}
                className={`p-3 rounded-xl text-xs font-bold border ${p2pAsset === 'ngn' ? 'bg-emerald-500/20 border-emerald-400 text-white' : 'bg-white/5 border-white/10 text-white/70'}`}
              >
                Send NGN Cash ({formatNairaFromKobo(ngnBalanceKobo)})
              </button>
              <button
                type="button"
                onClick={() => { setP2pAsset('pp'); setP2pAmount('20'); }}
                className={`p-3 rounded-xl text-xs font-bold border ${p2pAsset === 'pp' ? 'bg-cyan-500/20 border-cyan-400 text-white' : 'bg-white/5 border-white/10 text-white/70'}`}
              >
                Send PulsePoints ({ppBuckets.credits.toLocaleString()} Credits)
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Input
                aria-label="Recipient username"
                value={p2pRecipient}
                onChange={(e) => setP2pRecipient(e.target.value)}
                placeholder="@username"
                required
                className="bg-black/40 border-white/15 text-white"
              />
              <Input
                type="number"
                aria-label="Transfer amount"
                min={p2pAsset === 'ngn' ? 100 : 5}
                value={p2pAmount}
                onChange={(e) => setP2pAmount(e.target.value)}
                placeholder={p2pAsset === 'ngn' ? 'Amount (₦)' : 'Amount (PP)'}
                required
                className="bg-black/40 border-white/15 text-white"
              />
              <Input
                aria-label="Transfer note"
                value={p2pNote}
                onChange={(e) => setP2pNote(e.target.value)}
                placeholder="Note (optional)"
                className="bg-black/40 border-white/15 text-white"
              />
            </div>
            <Button type="submit" disabled={busy === 'transfer'} className="bg-cyan-500 hover:bg-cyan-400 text-black font-bold">
              {busy === 'transfer' ? <Loader2 className="w-4 h-4 animate-spin mr-1.5" /> : <Send className="w-4 h-4 mr-1.5" />}
              Send {p2pAsset === 'ngn' ? `₦${Number(p2pAmount || 0).toLocaleString()}` : `${Number(p2pAmount || 0).toLocaleString()} PP`}
            </Button>
          </form>
        )}

        {/* TAB 4: BANK LINKING & WITHDRAWALS */}
        {tab === 'withdraw' && (
          <div className="space-y-6">
            {/* Link Bank Account */}
            <form onSubmit={handleLinkBank} className="space-y-3">
              <h2 className="font-orbitron font-bold text-sm text-white">1. Link &amp; Verify Nigerian Bank Account</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  aria-label="Select Nigerian bank"
                  value={bankCode}
                  onChange={(e) => setBankCode(e.target.value)}
                  className="h-10 rounded-md bg-black/40 border border-white/15 px-3 text-xs text-white"
                >
                  {banks.map((b) => (
                    <option key={`${b.code}-${b.name}`} value={b.code}>{b.name}</option>
                  ))}
                </select>
                <Input
                  aria-label="10-digit bank account number"
                  value={acctNumber}
                  onChange={(e) => setAcctNumber(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  placeholder="10-digit Account Number"
                  minLength={10}
                  maxLength={10}
                  required
                  className="bg-black/40 border-white/15 text-white text-xs"
                />
                <Button type="submit" disabled={busy === 'bank'} className="bg-white/15 hover:bg-white/25 text-white font-bold text-xs">
                  {busy === 'bank' ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Verify & Save Bank'}
                </Button>
              </div>
            </form>

            {/* Request Withdrawal */}
            <form onSubmit={handleWithdraw} className="pt-5 border-t border-white/10 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-orbitron font-bold text-sm text-white">2. Request NGN Bank Withdrawal</h3>
                <span className="text-xs text-white/70">
                  Min: {formatNairaFromKobo(settings.min_withdrawal_kobo)} · Fee: {wdFeePct}%
                </span>
              </div>
              {savedBanks.length === 0 ? (
                <p className="text-xs text-amber-300">Link a bank account above before requesting a withdrawal.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select
                    aria-label="Destination bank account"
                    value={selectedBankId}
                    onChange={(e) => setSelectedBankId(e.target.value)}
                    className="h-10 rounded-md bg-black/40 border border-white/15 px-3 text-xs text-white"
                  >
                    {savedBanks.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.bank_name} — {b.account_number} ({b.account_name})
                      </option>
                    ))}
                  </select>
                  <Input
                    type="number"
                    aria-label="Withdrawal amount in NGN"
                    min={settings.min_withdrawal_kobo / 100}
                    value={withdrawNgn}
                    onChange={(e) => setWithdrawNgn(e.target.value)}
                    required
                    className="bg-black/40 border-white/15 text-white text-xs"
                  />
                  <Button type="submit" disabled={busy === 'withdraw'} className="bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-xs">
                    {busy === 'withdraw' ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Request Withdrawal'}
                  </Button>
                </div>
              )}
              <p className="text-[11px] text-white/65">
                All withdrawals are held safely in escrow and require Admin approval before Paystack Bank Transfer executes.
              </p>
            </form>

            {/* Withdrawal History */}
            {withdrawals.length > 0 && (
              <div className="pt-4 border-t border-white/10 space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-white/70">My Withdrawals</h4>
                {withdrawals.map((w) => (
                  <div key={w.id} className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-black/30 border border-white/10 text-xs">
                    <div>
                      <p className="font-bold text-white">{w.reference}</p>
                      <p className="text-white/65">Net: {formatNairaFromKobo(w.net_kobo)} (Fee: {formatNairaFromKobo(w.fee_kobo)})</p>
                    </div>
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold uppercase ${
                      w.status === 'paid' ? 'bg-emerald-500/20 text-emerald-300'
                      : w.status === 'rejected' || w.status === 'reversed' ? 'bg-rose-500/20 text-rose-300'
                      : 'bg-amber-500/20 text-amber-300'
                    }`}>
                      {w.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 5: VIP / ORGANIZER PRO SUBSCRIPTIONS */}
        {tab === 'plans' && (
          <div className="space-y-4">
            <h2 className="font-orbitron font-bold text-sm text-white">PulsePlay Memberships (Paystack Recurring Plans)</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="rounded-xl bg-black/30 border border-cyan-500/30 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-orbitron font-bold text-white">PulsePlay VIP</span>
                  <span className="text-cyan-300 font-bold text-sm">₦2,500 / mo</span>
                </div>
                <p className="text-xs text-white/70">Zero conversion fees, VIP badge, priority dispute review, and early tournament registration.</p>
                <Button
                  type="button"
                  size="sm"
                  disabled={busy === 'vip_monthly'}
                  onClick={() => handleSubscribe('vip_monthly')}
                  className="w-full bg-cyan-500 hover:bg-cyan-400 text-black font-bold"
                >
                  {busy === 'vip_monthly' ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Subscribe to VIP'}
                </Button>
              </div>
              <div className="rounded-xl bg-black/30 border border-purple-500/30 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-orbitron font-bold text-white">Organizer Pro</span>
                  <span className="text-purple-300 font-bold text-sm">₦10,000 / mo</span>
                </div>
                <p className="text-xs text-white/70">Custom Space branding, Paystack Split Subaccount payouts, and automated Discord/WhatsApp webhooks.</p>
                <Button
                  type="button"
                  size="sm"
                  disabled={busy === 'organizer_pro_monthly'}
                  onClick={() => handleSubscribe('organizer_pro_monthly')}
                  className="w-full bg-purple-600 hover:bg-purple-500 text-white font-bold"
                >
                  {busy === 'organizer_pro_monthly' ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Subscribe to Organizer Pro'}
                </Button>
              </div>
            </div>
            {subs.length > 0 && (
              <div className="space-y-2 pt-2">
                <p className="text-xs font-bold uppercase text-white/70">Active / Past Subscriptions</p>
                {subs.map((s) => (
                  <div key={s.id} className="p-2.5 rounded-lg bg-black/30 border border-white/10 flex items-center justify-between text-xs">
                    <span className="text-white font-semibold">{s.plan_name}</span>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 uppercase text-[11px] font-bold">{s.status}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
