import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

/**
 * Server-enforced platform capability switches.
 *
 * The authoritative check lives in the database / Edge Functions: every
 * financial RPC calls `public.platform_flag(<key>)` and refuses when it is
 * false. These client helpers are ADVISORY ONLY — they exist so the UI can
 * render a correct "temporarily unavailable" state instead of letting the user
 * start a flow that the server will reject.
 *
 * Never gate anything security-relevant on these alone.
 */
export type PlatformFlagKey =
  | 'operating_mode_real_money'
  | 'real_money_enabled'
  | 'pp_purchase_enabled'
  | 'pp_redemption_enabled'
  | 'paid_registration_enabled'
  | 'payout_processing_enabled';

/** True only when the platform is server-authoritatively in REAL_MONEY mode. */
export function useIsRealMoneyMode(): boolean {
  return usePlatformFlag('real_money_enabled').enabled;
}

// Fail closed: until we hear otherwise from the server, treat money features as off.
const DEFAULT_STATE: Record<PlatformFlagKey, boolean> = {
  operating_mode_real_money: false,
  real_money_enabled: false,
  pp_purchase_enabled: false,
  pp_redemption_enabled: false,
  paid_registration_enabled: false,
  payout_processing_enabled: false,
};

let cache: Record<string, boolean> | null = null;
let inflight: Promise<Record<string, boolean>> | null = null;

async function loadFlags(): Promise<Record<string, boolean>> {
  if (cache) return cache;
  if (inflight) return inflight;

  inflight = (async () => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from('platform_flags')
        .select('key, enabled');
      if (error) throw error;

      const rows = (data as { key: string; enabled: boolean }[]) ?? [];
      const map: Record<string, boolean> = { ...DEFAULT_STATE };
      for (const row of rows) map[row.key] = row.enabled;

      // Mirror the server's gate semantics: money-movement capabilities require
      // operating_mode_real_money AND real_money_enabled AND the specific key.
      const realMoneyMode = map.operating_mode_real_money === true && map.real_money_enabled === true;
      map.real_money_enabled = realMoneyMode; // expose the *effective* mode under this key
      for (const k of [
        'pp_purchase_enabled',
        'pp_redemption_enabled',
        'paid_registration_enabled',
        'payout_processing_enabled',
      ] as const) {
        map[k] = realMoneyMode && map[k] === true;
      }

      cache = map;
      return map;
    } catch {
      // Network / table-missing / RLS — fail closed.
      return { ...DEFAULT_STATE };
    } finally {
      inflight = null;
    }
  })();

  return inflight;
}

/** Imperative one-shot read (e.g. inside an event handler before a mutation). */
export async function getPlatformFlag(key: PlatformFlagKey): Promise<boolean> {
  const flags = await loadFlags();
  return flags[key] ?? false;
}

/** Clear the in-memory cache (call after an admin toggles a flag). */
export function invalidatePlatformFlags(): void {
  cache = null;
}

/**
 * Reactive read for components. Returns `false` until the flags have loaded,
 * so the UI defaults to the safe (disabled) state.
 */
export function usePlatformFlag(key: PlatformFlagKey): { enabled: boolean; loading: boolean } {
  const [enabled, setEnabled] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    let cancelled = false;
    loadFlags().then((flags) => {
      if (cancelled) return;
      setEnabled(flags[key] ?? false);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [key]);

  return { enabled, loading };
}
