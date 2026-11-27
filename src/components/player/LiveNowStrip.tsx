import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Radio, ArrowUpRight } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { FLAG_KEYS, getFlag } from '@/lib/featureFlags';

interface LiveMatchSummary {
  id: string;
  tournament_id: string;
  round: number;
  status: string;
  tournaments?: { name: string } | null;
}

/**
 * LiveNowStrip — shows currently active matches across PulsePlay so visitors
 * immediately feel live competitive momentum. Renders nothing when no matches are live.
 */
export function LiveNowStrip(): React.ReactElement | null {
  const [liveMatches, setLiveMatches] = useState<LiveMatchSummary[]>([]);
  const enabled = getFlag(FLAG_KEYS.USE_PLAYER_GUIDANCE);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;

    async function fetchLive() {
      try {
        const { data } = await supabase
          .from('matches')
          .select('id, tournament_id, round, status, tournaments(name)')
          .in('status', ['in_progress', 'awaiting_proof'])
          .order('created_at', { ascending: false })
          .limit(6);

        if (!cancelled && data) {
          setLiveMatches(data as unknown as LiveMatchSummary[]);
        }
      } catch {
        // Silent fallback
      }
    }

    fetchLive();
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  if (!enabled || liveMatches.length === 0) return null;

  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3 sm:p-4">
      <div className="flex items-center gap-2 mb-2.5">
        <span className="relative flex h-2.5 w-2.5">
          <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75" />
          <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500" />
        </span>
        <span className="font-orbitron text-xs font-bold uppercase tracking-wider text-white flex items-center gap-1.5">
          <Radio className="w-3.5 h-3.5 text-rose-400" /> Live Now ({liveMatches.length})
        </span>
      </div>
      <div className="flex gap-2.5 overflow-x-auto pb-1 scrollbar-thin">
        {liveMatches.map((m) => (
          <Link
            key={m.id}
            to={`/tournaments/${m.tournament_id}`}
            className="flex-shrink-0 px-3 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 transition-colors flex items-center gap-2"
          >
            <div>
              <p className="text-xs font-semibold text-white truncate max-w-[180px]">
                {m.tournaments?.name ?? 'Live Tournament'}
              </p>
              <p className="text-[10px] text-white/60 uppercase tracking-wide">
                Round {m.round} · {m.status === 'awaiting_proof' ? 'Awaiting Proof' : 'In Progress'}
              </p>
            </div>
            <ArrowUpRight className="w-3.5 h-3.5 text-cyan-400 flex-shrink-0" />
          </Link>
        ))}
      </div>
    </div>
  );
}
