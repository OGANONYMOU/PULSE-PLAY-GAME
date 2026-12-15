import React, { useState } from 'react';
import { Loader2, Landmark, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { callPaystackFinance } from '@/lib/payments/paystack';

export interface SavedBank {
  id: string;
  bank_code: string;
  bank_name: string;
  account_number: string;
  account_name: string;
  recipient_code: string | null;
  is_default: boolean;
}

const field = 'h-11 w-full rounded-lg bg-black/40 border border-white/15 px-3 text-sm text-white';
const label = 'flex flex-col gap-1.5 text-[11px] font-semibold text-white/70';

/** Where withdrawals are paid. Saved once on the profile; the preferred one is used automatically. */
export function WithdrawalBankAccount({ banks, saved, onChanged }: {
  banks: { name: string; code: string }[];
  saved: SavedBank[];
  onChanged: () => Promise<void>;
}): React.ReactElement {
  const [adding, setAdding] = useState(false);
  const [bankCode, setBankCode] = useState('058');
  const [accountNumber, setAccountNumber] = useState('');
  const [busy, setBusy] = useState(false);
  const showForm = adding || saved.length === 0;

  const run = async (work: () => Promise<string>, failure: string) => {
    setBusy(true);
    try {
      const done = await work();
      await onChanged();
      toast.success(done);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : failure);
    } finally {
      setBusy(false);
    }
  };

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      const res = await callPaystackFinance<{ bank_account: SavedBank }>('resolve_bank', {
        bank_code: bankCode,
        bank_name: banks.find((b) => b.code === bankCode)?.name ?? 'Nigerian Bank',
        account_number: accountNumber,
      });
      setAccountNumber('');
      setAdding(false);
      return `Saved: ${res.bank_account.account_name}`;
    }, 'Could not verify that account');
  };

  const prefer = (id: string) => run(async () => {
    await callPaystackFinance('set_default_bank', { bank_account_id: id });
    return 'Withdrawals will go to this account';
  }, 'Could not change your account');

  return (
    <section aria-labelledby="withdrawal-account" className="space-y-3">
      <h2 id="withdrawal-account" className="font-orbitron font-bold text-sm text-white flex items-center gap-2">
        <Landmark className="w-4 h-4 text-emerald-400" /> Withdrawal Bank Account
      </h2>

      {saved.length > 0 && (
        <fieldset disabled={busy} className="space-y-2">
          <legend className="sr-only">Preferred account for withdrawals</legend>
          {saved.map((b) => (
            <label key={b.id} className={`flex items-center gap-3 rounded-xl border p-3 cursor-pointer ${b.is_default ? 'border-emerald-400 bg-emerald-500/10' : 'border-white/10 bg-black/20'}`}>
              <input type="radio" name="preferred-bank" checked={b.is_default} onChange={() => prefer(b.id)} className="accent-emerald-400" />
              <span className="min-w-0 text-xs">
                <span className="block font-bold text-white truncate">{b.account_name}</span>
                <span className="block text-white/60">{b.bank_name} · ••••{b.account_number.slice(-4)}</span>
              </span>
              {b.is_default && <span className="ml-auto text-[11px] font-bold text-emerald-300">Preferred</span>}
            </label>
          ))}
        </fieldset>
      )}

      {showForm ? (
        <form onSubmit={save} className="rounded-xl border border-white/10 bg-black/20 p-4 space-y-3">
          <p className="text-xs text-white/60">Save the account you want to be paid into. You only do this once.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className={label}>
              Bank
              <select value={bankCode} onChange={(e) => setBankCode(e.target.value)} className={field}>
                {banks.map((b) => <option key={`${b.code}-${b.name}`} value={b.code}>{b.name}</option>)}
              </select>
            </label>
            <label className={label}>
              Account number
              <Input
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, '').slice(0, 10))}
                placeholder="10 digits"
                inputMode="numeric"
                autoComplete="off"
                required
                minLength={10}
                className={field}
              />
            </label>
          </div>
          <div className="flex gap-2">
            <Button type="submit" disabled={busy} className="h-11 bg-emerald-500 hover:bg-emerald-400 text-black font-bold text-xs">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Verify & save account'}
            </Button>
            {saved.length > 0 && (
              <Button type="button" variant="ghost" className="h-11 text-xs" onClick={() => setAdding(false)}>Cancel</Button>
            )}
          </div>
        </form>
      ) : (
        <Button type="button" variant="ghost" className="h-11 text-xs text-white/80" onClick={() => setAdding(true)}>
          <Plus className="w-4 h-4 mr-1" /> Add another account
        </Button>
      )}
    </section>
  );
}
