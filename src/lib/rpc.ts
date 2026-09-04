/**
 * Typed wrappers for the financial Supabase RPCs and Edge Functions.
 *
 * Purpose: keep `as any` off the money paths. The generated `src/types/database.ts`
 * does not yet include the Phase 1-8 RPCs (regenerate with
 * `supabase gen types typescript` once the migrations are applied). Until then
 * these hand-written shapes are the single typed boundary — one `as any` here,
 * behind a checked signature, instead of scattered through the pages.
 */
import { supabase } from '@/lib/supabase';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export type JoinTournamentResult = {
  success: boolean;
  tournament_id: string;
  reactivated: boolean;
  fee_charged: number;
  status: string;
};

export type RpcResult<T> = { data: T | null; error: { message: string; code?: string } | null };

export async function joinTournament(args: {
  tournamentId: string;
  inGameUsername?: string | null;
  clientRequestId?: string;
}): Promise<RpcResult<JoinTournamentResult>> {
  const { data, error } = await db.rpc('join_tournament', {
    p_tournament_id: args.tournamentId,
    p_in_game_username: args.inGameUsername ?? null,
    p_client_request_id: args.clientRequestId ?? crypto.randomUUID(),
  });
  return { data: (data as JoinTournamentResult) ?? null, error: error ?? null };
}

export async function withdrawFromTournament(tournamentId: string): Promise<RpcResult<{ success: boolean; refunded: boolean; amount: number }>> {
  const { data, error } = await db.rpc('withdraw_from_tournament', { p_tournament_id: tournamentId });
  return { data: data ?? null, error: error ?? null };
}

export type PurchaseInitResult = {
  reference: string;
  pp_amount: number;
  authorization_url: string;
  access_code?: string;
};

export async function purchaseInit(amountKobo: number): Promise<RpcResult<PurchaseInitResult>> {
  const { data, error } = await db.functions.invoke('paystack-purchase-init', {
    body: { amount_kobo: Math.round(amountKobo) },
  });
  return { data: (data as PurchaseInitResult) ?? null, error: error ?? null };
}

export async function requestPayout(args: {
  ppAmount: number;
  bankCode: string;
  accountLast4: string;
}): Promise<RpcResult<{ id: string; state: string }>> {
  const { data, error } = await db.rpc('request_payout', {
    p_pp_amount: args.ppAmount,
    p_bank_code: args.bankCode,
    p_account_last4: args.accountLast4,
  });
  return { data: data ?? null, error: error ?? null };
}

export type WalletTxnRow = {
  id: string;
  type: string;
  amount: number;
  currency: string;
  status: string;
  notes: string | null;
  created_at: string;
  tournament_id: string;
};

/**
 * Reads the two tables that back the wallet UI: the append-only
 * pulsepoints_ledger (authoritative balance = Σ delta) and the human-readable
 * tournament_wallet_transactions projection. One typed boundary; no `as any`
 * in the hook.
 */
export async function walletSnapshot(userId: string): Promise<{
  balance: number;
  transactions: WalletTxnRow[];
}> {
  const [ledgerRes, txnRes] = await Promise.all([
    db.from('pulsepoints_ledger').select('delta').eq('user_id', userId),
    db.from('tournament_wallet_transactions')
      .select('id, type, amount, currency, status, notes, created_at, tournament_id')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(25),
  ]);
  const ledger = (ledgerRes.data as { delta: number }[] | null) ?? [];
  const balance = ledger.reduce((acc, r) => acc + (r.delta ?? 0), 0);
  const transactions = (txnRes.data as WalletTxnRow[] | null) ?? [];
  return { balance, transactions };
}
