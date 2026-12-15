import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Swords, Clock, Trophy, ArrowRight, ShieldAlert, CheckCircle2 } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { FLAG_KEYS, getFlag } from '@/lib/featureFlags';

interface NextMatchRow {
  id: string;
  tournament_id: string;
  round: number;
  status: string;
  proof_due_at: string | null;
  tournaments?: { name: string } | null;
}

interface UpcomingRegistrationRow {
  tournament_id: string;
  status: string;
  tournaments?: { id: string; name: string; date: string; status: string } | null;
}

/**
 * PlayerNextStepCard — surfaces the signed-in player's single most urgent action:
 * 1) Active / awaiting-proof / disputed Match Room
 * 2) Upcoming registered tournament check-in / kickoff
 */
export function PlayerNextStepCard(): React.ReactElement | null {
  const { user, isAuthenticated } = useAuth();
  const [activeMatch, setActiveMatch] = useState<NextMatchRow | null>(null);
  const [nextTournament, setNextTournament] = useState<UpcomingRegistrationRow | null>(null);
  const [loaded, setLoaded] = useState(false);

  const enabled = getFlag(FLAG_KEYS.USE_PLAYER_GUIDANCE);

  useEffect(() => {
    if (!enabled || !isAuthenticated || !user?.id) {
      setLoaded(true);
      return;
    }

    let cancelled = false;

    async function loadGuidance() {
      try {
        // 1. Check direct active matches where user is player1 or player2
        const { data: matchRows } = await supabase
          .from('matches')
          .select('id, tournament_id, round, status, proof_due_at, tournaments(name)')
          .or(`player1_id.eq.${user!.id},player2_id.eq.${user!.id}`)
          .in('status', ['awaiting_proof', 'disputed', 'in_progress', 'scheduled'])
          .order('created_at', { ascending: false })
          .limit(4);

        if (!cancelled && matchRows && matchRows.length > 0) {
          const priority = ['awaiting_proof', 'disputed', 'in_progress', 'scheduled'];
          const sorted = [...(matchRows as unknown as NextMatchRow[])].sort(
            (a, b) => priority.indexOf(a.status) - priority.indexOf(b.status)
          );
          setActiveMatch(sorted[0]);
          setLoaded(true);
          return;
        }

        // 2. Fallback: next registered upcoming/ongoing tournament
        const { data: regRows } = await supabase
          .from('tournament_participants')
          .select('tournament_id, status, tournaments(id, name, date, status)')
          .eq('user_id', user!.id)
          .in('status', ['joined', 'checked_in'])
          .limit(5);

        if (!cancelled && regRows && regRows.length > 0) {
          const upcoming = (regRows as unknown as UpcomingRegistrationRow[]).find(
            (r) => r.tournaments && (r.tournaments.status === 'ongoing' || r.tournaments.status === 'upcoming')
          );
          if (upcoming) setNextTournament(upcoming);
        }
      } catch {
        // Non-blocking guidance widget
      } finally {
        if (!cancelled) setLoaded(true);
      }
    }

    loadGuidance();
    return () => {
      cancelled = true;
    };
  }, [enabled, isAuthenticated, user]);

  if (!enabled || !isAuthenticated || !loaded) return null;
  if (!activeMatch && !nextTournament) return null;

  if (activeMatch) {
    const isUrgent = activeMatch.status === 'awaiting_proof' || activeMatch.status === 'disputed';
    const tournamentName = activeMatch.tournaments?.name ?? 'Tournament Match';
    const dueLabel = activeMatch.proof_due_at
      ? `Proof due ${formatDistanceToNow(new Date(activeMatch.proof_due_at), { addSuffix: true })}`
      : `Round ${activeMatch.round}`;

    return (
      <div
        className={`rounded-2xl border p-4 sm:p-5 backdrop-blur-md flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
          isUrgent
            ? 'bg-amber-500/10 border-amber-500/40'
            : 'bg-cyan-500/10 border-cyan-500/30'
        }`}
      >
        <div className="flex items-start gap-3">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${
              isUrgent ? 'bg-amber-500/20 text-amber-300' : 'bg-cyan-500/20 text-cyan-300'
            }`}
          >
            {activeMatch.status === 'disputed' ? (
              <ShieldAlert className="w-5 h-5" />
            ) : (
              <Swords className="w-5 h-5" />
            )}
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-white/60">
              Your Next Step · {activeMatch.status.replace(/_/g, ' ')}
            </p>
            <h3 className="font-orbitron font-bold text-sm sm:text-base text-white">
              {tournamentName} — Round {activeMatch.round}
            </h3>
            <p className="text-xs text-white/70 flex items-center gap-1.5 mt-0.5">
              <Clock className="w-3.5 h-3.5 text-cyan-400" />
              {activeMatch.status === 'awaiting_proof'
                ? `${dueLabel} · Upload your scoreboard screenshot for instant OCR pre-check`
                : activeMatch.status === 'disputed'
                  ? 'Dispute open — submit additional proof or monitor referee ruling'
                  : 'Enter your private Match Room to coordinate with your opponent'}
            </p>
          </div>
        </div>
        <Button asChild className="bg-cyan-500 hover:bg-cyan-400 text-black font-bold shrink-0">
          <Link to={`/match-room/${activeMatch.id}`}>
            Enter Match Room <ArrowRight className="w-4 h-4 ml-1.5" />
          </Link>
        </Button>
      </div>
    );
  }

  if (nextTournament?.tournaments) {
    const t = nextTournament.tournaments;
    return (
      <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-300 flex items-center justify-center flex-shrink-0">
            {nextTournament.status === 'checked_in' ? (
              <CheckCircle2 className="w-5 h-5" />
            ) : (
              <Trophy className="w-5 h-5" />
            )}
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-300">
              Registered · {nextTournament.status === 'checked_in' ? 'Checked In' : 'Upcoming Tournament'}
            </p>
            <h3 className="font-orbitron font-bold text-sm sm:text-base text-white">{t.name}</h3>
            <p className="text-xs text-white/70 mt-0.5">
              Starts {formatDistanceToNow(new Date(t.date), { addSuffix: true })}
            </p>
          </div>
        </div>
        <Button asChild variant="outline" className="border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/20 shrink-0">
          <Link to={`/tournaments/${t.id}`}>
            View Bracket <ArrowRight className="w-4 h-4 ml-1.5" />
          </Link>
        </Button>
      </div>
    );
  }

  return null;
}
