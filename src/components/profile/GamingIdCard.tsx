import React, { useEffect, useState, useCallback } from 'react';
import { Gamepad2, ShieldCheck, Clock, AlertTriangle, Plus, Trash2, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  GAME_CONNECTORS,
  getDivisionMeta,
  type SkillDivision,
  type SupportedGameSlug,
} from '@/lib/divisions/skillDivisions';

interface LinkedGameAccount {
  id: string;
  game_slug: SupportedGameSlug;
  in_game_uid: string;
  in_game_name: string;
  region: string;
  verification_status: 'pending' | 'verified' | 'flagged';
}

interface DivisionRow {
  game_slug: string;
  division: SkillDivision;
  rating: number;
}

const GAME_LABELS: Record<SupportedGameSlug, string> = {
  efootball: 'eFootball',
  fc_mobile: 'EA FC Mobile',
  codm: 'Call of Duty Mobile',
  pubg: 'PUBG Mobile',
  free_fire: 'Free Fire',
  valorant: 'Valorant',
  brawl_stars: 'Brawl Stars',
};

interface GamingIdCardProps {
  userId: string;
  isOwnProfile: boolean;
}

/**
 * Displays a player's linked Gaming IDs (anti-smurf unique UIDs) and Skill Divisions,
 * and allows profile owners to link new game accounts.
 */
export function GamingIdCard({ userId, isOwnProfile }: GamingIdCardProps): React.ReactElement {
  const [accounts, setAccounts] = useState<LinkedGameAccount[]>([]);
  const [divisions, setDivisions] = useState<Record<string, DivisionRow>>({});
  const [loading, setLoading] = useState(true);

  const [adding, setAdding] = useState(false);
  const [gameSlug, setGameSlug] = useState<SupportedGameSlug>('efootball');
  const [uid, setUid] = useState('');
  const [ign, setIgn] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [{ data: accRows }, { data: divRows }] = await Promise.all([
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (supabase as any)
          .from('user_game_accounts')
          .select('id, game_slug, in_game_uid, in_game_name, region, verification_status')
          .eq('user_id', userId)
          .order('created_at', { ascending: true }),
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (supabase as any)
          .from('skill_divisions')
          .select('game_slug, division, rating')
          .eq('user_id', userId),
      ]);

      setAccounts((accRows as LinkedGameAccount[]) ?? []);
      const divMap: Record<string, DivisionRow> = {};
      for (const d of (divRows as DivisionRow[]) ?? []) {
        divMap[d.game_slug] = d;
      }
      setDivisions(divMap);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    load();
  }, [load]);

  const handleLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const connector = GAME_CONNECTORS[gameSlug];
    if (!connector.validateUidFormat(uid)) {
      toast.error(`Invalid ${GAME_LABELS[gameSlug]} UID format.`);
      return;
    }

    setSaving(true);
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any).from('user_game_accounts').insert({
        user_id: userId,
        game_slug: gameSlug,
        in_game_uid: uid.trim(),
        in_game_name: ign.trim(),
        region: 'Africa',
      });
      if (error) throw error;
      toast.success(`${GAME_LABELS[gameSlug]} ID linked (pending verification).`);
      setUid('');
      setIgn('');
      setAdding(false);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not link game account');
    } finally {
      setSaving(false);
    }
  };

  const handleUnlink = async (id: string) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { error } = await (supabase as any).from('user_game_accounts').delete().eq('id', id);
    if (error) toast.error(error.message);
    else {
      toast.success('Game account unlinked.');
      await load();
    }
  };

  return (
    <div className="rounded-2xl border border-border bg-white/[0.03] p-5 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-orbitron text-sm font-bold text-white flex items-center gap-2">
          <Gamepad2 className="w-4 h-4 text-cyan-400" /> Verified Gaming IDs &amp; Divisions
        </h2>
        {isOwnProfile && (
          <Button size="sm" variant="outline" onClick={() => setAdding((v) => !v)} className="text-xs border-cyan-500/40 text-cyan-300">
            <Plus className="w-3.5 h-3.5 mr-1" /> Link Game ID
          </Button>
        )}
      </div>

      {adding && isOwnProfile && (
        <form onSubmit={handleLink} className="rounded-xl bg-black/40 border border-white/10 p-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <select
              value={gameSlug}
              onChange={(e) => setGameSlug(e.target.value as SupportedGameSlug)}
              className="h-10 rounded-lg bg-black/60 border border-border px-3 text-xs text-white"
            >
              {(Object.keys(GAME_LABELS) as SupportedGameSlug[]).map((slug) => (
                <option key={slug} value={slug}>
                  {GAME_LABELS[slug]}
                </option>
              ))}
            </select>
            <Input
              value={uid}
              onChange={(e) => setUid(e.target.value)}
              placeholder="In-Game UID (unique)"
              required
              className="bg-black/60 border-border text-white text-xs"
            />
            <Input
              value={ign}
              onChange={(e) => setIgn(e.target.value)}
              placeholder="In-Game Display Name"
              required
              className="bg-black/60 border-border text-white text-xs"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={() => setAdding(false)}>Cancel</Button>
            <Button type="submit" size="sm" disabled={saving} className="bg-cyan-500 text-black font-bold">
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Save Game ID'}
            </Button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="h-16 rounded-xl bg-white/5 animate-pulse" />
      ) : accounts.length === 0 ? (
        <p className="text-xs text-white/55">
          No game accounts linked yet. Linking your unique UID unlocks verified tournament seeding and anti-smurf protection.
        </p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {accounts.map((acc) => {
            const div = divisions[acc.game_slug];
            const divMeta = getDivisionMeta(div?.division ?? 'bronze');
            return (
              <div
                key={acc.id}
                className="rounded-xl border border-white/10 bg-black/30 p-3.5 flex items-start justify-between gap-2"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold text-white">{GAME_LABELS[acc.game_slug]}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${divMeta.colorClass}`}>
                      {divMeta.label} {div ? `(${div.rating})` : ''}
                    </span>
                  </div>
                  <p className="text-xs text-cyan-200 truncate">
                    {acc.in_game_name} <span className="text-white/45 font-mono">#{acc.in_game_uid}</span>
                  </p>
                  <p className="text-[10px] inline-flex items-center gap-1 text-white/60">
                    {acc.verification_status === 'verified' ? (
                      <><ShieldCheck className="w-3 h-3 text-emerald-400" /> Verified GID</>
                    ) : acc.verification_status === 'flagged' ? (
                      <><AlertTriangle className="w-3 h-3 text-rose-400" /> Flagged</>
                    ) : (
                      <><Clock className="w-3 h-3 text-amber-400" /> Pending Verification</>
                    )}
                  </p>
                </div>
                {isOwnProfile && (
                  <button
                    type="button"
                    onClick={() => handleUnlink(acc.id)}
                    className="text-white/40 hover:text-rose-400 p-1"
                    title="Unlink game account"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
