import React, { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { Trophy, Swords, Share2, Tv, Calendar, ArrowLeft, Loader2, CheckCircle2 } from 'lucide-react';
import { format } from 'date-fns';
import { supabase } from '@/lib/supabase';
import { SEO } from '@/components/SEO';
import { Button } from '@/components/ui/button';
import { SITE_URL } from '@/lib/siteConfig';
import { ShareResultCardModal } from '@/components/share/ShareResultCardModal';

interface PublicMatchData {
  id: string;
  tournament_id: string;
  round: number;
  status: string;
  score: string | null;
  created_at: string;
  player1?: { username: string } | null;
  player2?: { username: string } | null;
  winner?: { username: string } | null;
  tournaments?: { name: string; games?: { name: string } | null } | null;
}

/**
 * Public, SEO-indexable Match Record page (/match/:matchId).
 * Deliberately separated from the private, noindex Match Room (/match-room/:matchId)
 * so search engines index verified fixtures without leaking private chat or proofs.
 */
export function PublicMatchRecord(): React.ReactElement {
  const { matchId } = useParams<{ matchId: string }>();
  const [match, setMatch] = useState<PublicMatchData | null>(null);
  const [loading, setLoading] = useState(true);
  const [shareOpen, setShareOpen] = useState(false);

  useEffect(() => {
    if (!matchId) {
      setLoading(false);
      return;
    }
    let cancelled = false;

    async function load() {
      try {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data } = await (supabase as any)
          .from('matches')
          .select('id, tournament_id, round, status, score, created_at, player1:player1_id(username), player2:player2_id(username), winner:winner_id(username), tournaments(name, games(name))')
          .eq('id', matchId)
          .maybeSingle();

        if (!cancelled) setMatch((data as PublicMatchData | null) ?? null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => { cancelled = true; };
  }, [matchId]);

  if (loading) {
    return (
      <div className="min-h-screen pt-24 flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-cyan-400" />
      </div>
    );
  }

  if (!match) {
    return (
      <div className="min-h-screen pt-24 flex items-center justify-center px-4">
        <div className="max-w-md w-full rounded-2xl border border-border bg-white/5 p-8 text-center space-y-4">
          <Swords className="w-12 h-12 text-white/40 mx-auto" />
          <h1 className="font-orbitron text-xl font-bold text-white">Match Record Not Found</h1>
          <Button asChild className="bg-cyan-500 text-black font-bold">
            <Link to="/tournaments">Browse Tournaments</Link>
          </Button>
        </div>
      </div>
    );
  }

  const p1 = match.player1?.username ?? 'Player 1';
  const p2 = match.player2?.username ?? 'Player 2';
  const tName = match.tournaments?.name ?? 'PulsePlay Tournament';
  const gName = match.tournaments?.games?.name ?? 'Esports';
  const scoreLabel = match.score ?? 'VS';
  const matchUrl = `${SITE_URL}/match/${match.id}`;

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'SportsEvent',
    name: `${p1} vs ${p2} — ${tName}`,
    sport: gName,
    startDate: match.created_at,
    url: matchUrl,
    competitor: [
      { '@type': 'Person', name: p1 },
      { '@type': 'Person', name: p2 },
    ],
  };

  return (
    <div className="min-h-screen pt-20 pb-24 px-4 sm:px-6">
      <SEO
        title={`${p1} vs ${p2} (${scoreLabel}) — ${tName}`}
        description={`Official PulsePlay match record for ${p1} vs ${p2} in ${tName} (${gName}, Round ${match.round}).`}
        url={`/match/${match.id}`}
        jsonLd={jsonLd}
      />

      <div className="max-w-3xl mx-auto space-y-6">
        <Link
          to={`/tournaments/${match.tournament_id}`}
          className="inline-flex items-center gap-1.5 text-xs text-white/60 hover:text-cyan-400"
        >
          <ArrowLeft className="w-4 h-4" /> Back to {tName}
        </Link>

        <div className="gaming-card p-6 sm:p-10 text-center space-y-6">
          <div className="space-y-1">
            <p className="text-xs font-bold uppercase tracking-widest text-cyan-400">
              {gName} · Round {match.round}
            </p>
            <h1 className="font-orbitron text-xl sm:text-2xl font-black text-white">{tName}</h1>
            <p className="text-xs text-white/50 flex items-center justify-center gap-1.5">
              <Calendar className="w-3.5 h-3.5" /> {format(new Date(match.created_at), 'MMM d, yyyy')}
              {' · '}
              <span className="uppercase">{match.status.replace(/_/g, ' ')}</span>
            </p>
          </div>

          <div className="rounded-2xl border border-cyan-500/30 bg-cyan-500/5 py-8 px-4 grid grid-cols-3 items-center gap-2">
            <div>
              <p className="font-orbitron text-base sm:text-xl font-bold text-white truncate">{p1}</p>
            </div>
            <div>
              <p className="font-orbitron text-3xl sm:text-5xl font-black text-cyan-300">{scoreLabel}</p>
            </div>
            <div>
              <p className="font-orbitron text-base sm:text-xl font-bold text-white truncate">{p2}</p>
            </div>
          </div>

          {match.winner?.username && (
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-bold">
              <CheckCircle2 className="w-4 h-4" /> Verified Winner: {match.winner.username}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <Button onClick={() => setShareOpen(true)} className="bg-cyan-500 hover:bg-cyan-400 text-black font-bold">
              <Share2 className="w-4 h-4 mr-1.5" /> Share Result Card
            </Button>
            <Button asChild variant="outline" className="border-white/20 text-white hover:bg-white/10">
              <Link to={`/cast/match/${match.id}`}>
                <Tv className="w-4 h-4 mr-1.5" /> OBS Overlay
              </Link>
            </Button>
            <Button asChild variant="ghost" className="text-white/70 hover:text-white">
              <Link to={`/tournaments/${match.tournament_id}`}>
                <Trophy className="w-4 h-4 mr-1.5" /> View Bracket
              </Link>
            </Button>
          </div>
        </div>
      </div>

      <ShareResultCardModal
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        spec={{
          tournamentName: tName,
          gameName: gName,
          roundLabel: `Round ${match.round}`,
          player1Name: p1,
          player2Name: p2,
          scoreLabel,
          winnerName: match.winner?.username ?? null,
          isVerified: match.status === 'verified' || match.status === 'settled',
          matchUrl,
        }}
      />
    </div>
  );
}
