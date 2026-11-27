import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { subscriptionManager } from '@/lib/realtime/subscriptionManager';
import { SEO } from '@/components/SEO';

interface OverlayMatch {
  id: string;
  round: number;
  status: string;
  score: string | null;
  player1?: { username: string } | null;
  player2?: { username: string } | null;
  tournaments?: { name: string } | null;
}

/**
 * Zero-chrome OBS Browser Source scoreboard overlay (/cast/match/:matchId).
 * Transparent background, real-time score updates via Supabase Realtime,
 * and noindex so streamers can drop it directly into OBS / Streamlabs.
 */
export function CastMatchOverlay(): React.ReactElement {
  const { matchId } = useParams<{ matchId: string }>();
  const [match, setMatch] = useState<OverlayMatch | null>(null);

  useEffect(() => {
    if (!matchId) return;
    let cancelled = false;

    async function fetchOverlay() {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data } = await (supabase as any)
        .from('matches')
        .select('id, round, status, score, player1:player1_id(username), player2:player2_id(username), tournaments(name)')
        .eq('id', matchId)
        .maybeSingle();
      if (!cancelled && data) setMatch(data as OverlayMatch);
    }

    fetchOverlay();

    const subId = subscriptionManager.subscribe({
      table: 'matches',
      event: 'UPDATE',
      filter: `id=eq.${matchId}`,
      callback: (payload) => {
        setMatch((prev) =>
          prev
            ? {
                ...prev,
                status: String(payload.new.status ?? prev.status),
                score: (payload.new.score as string | null) ?? prev.score,
              }
            : prev
        );
      },
    });

    return () => {
      cancelled = true;
      subscriptionManager.unsubscribe(subId);
    };
  }, [matchId]);

  const p1 = match?.player1?.username ?? 'PLAYER 1';
  const p2 = match?.player2?.username ?? 'PLAYER 2';
  const score = match?.score ?? '0 - 0';

  return (
    <div className="min-h-screen w-full bg-transparent flex items-start justify-center p-6 pointer-events-none select-none">
      <SEO title="PulsePlay Live Overlay" noindex />
      <div className="inline-flex items-center gap-4 px-6 py-3 rounded-2xl bg-[#070b14]/90 border border-cyan-400/50 shadow-2xl backdrop-blur-md">
        <div className="text-right min-w-[120px]">
          <p className="font-orbitron font-black text-base text-white tracking-wide uppercase truncate max-w-[180px]">
            {p1}
          </p>
        </div>

        <div className="px-4 py-1.5 rounded-xl bg-cyan-500/20 border border-cyan-400/50 text-center">
          <p className="font-orbitron font-black text-2xl text-cyan-300 leading-none">{score}</p>
          <p className="text-[11px] font-bold uppercase tracking-widest text-white/70 mt-1">
            {match?.tournaments?.name ? `${match.tournaments.name.slice(0, 22)} · R${match.round}` : 'PULSEPLAY LIVE'}
          </p>
        </div>

        <div className="text-left min-w-[120px]">
          <p className="font-orbitron font-black text-base text-white tracking-wide uppercase truncate max-w-[180px]">
            {p2}
          </p>
        </div>
      </div>
    </div>
  );
}
