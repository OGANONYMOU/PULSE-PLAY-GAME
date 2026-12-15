import { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { Trophy, Users, Calendar, Clock, Zap, Play, CheckCircle, Loader2, ArrowLeft, Sword, Crown, Flag, Bell, Info, UserCheck, UserPlus, Lock, UserX, Settings, Target, Crosshair } from 'lucide-react';
import { FootballBracket } from '@/components/tournament/FootballBracket';
import { supabase, supabaseUntyped } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';
import { formatDistanceToNow, format } from 'date-fns';
import { type FraudFlag } from '@/lib/fraud/fraudDetection';
import { resolveGameImage } from '@/lib/gameImages';
import { TournamentOrganizerPanel } from '@/components/tournament/Tournamentorganizerpanel';
import { BRGameResultModal, type BRScoringConfig } from '@/components/tournament/BRGameResultModal';
import { RoomCodePanel } from '@/components/tournament/RoomCodePanel';
import { ModalShell } from '@/components/ui/modal-shell';
import { MatchActionDrawer } from './tournament-detail/MatchActionDrawer';
import { BRStandingsTable, FixtureView, LiveFeed, ParticipantsList, StandingsTable } from './tournament-detail/TournamentTabs';
import { WithdrawConfirmModal } from './tournament-detail/WithdrawConfirmModal';
import { type BRStanding, type Fixture, type Match, type Participant, type Round, type Standing, type TournPost, type TournamentFull } from './tournament-detail/types';
type OrganizerPanelProps = React.ComponentProps<typeof TournamentOrganizerPanel>;

export function TournamentDetail() {
  const { id } = useParams<{ id: string }>();
  const { user, isAuthenticated, isAdmin } = useAuth();
  const navigate = useNavigate();
  const [tournament, setTournament] = useState<TournamentFull | null>(null);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [rounds, setRounds] = useState<Round[]>([]);
  const [matches, setMatches] = useState<Match[]>([]);
  const [posts, setPosts] = useState<TournPost[]>([]);
  const [fixtures, setFixtures] = useState<Fixture[]>([]);
  const [standings, setStandings] = useState<Standing[]>([]);
  const [brStandings, setBRStandings] = useState<BRStanding[]>([]);
  const [fraudFlags, setFraudFlags] = useState<FraudFlag[]>([]);
  const [fraudRisk, setFraudRisk] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<
    'overview' | 'bracket' | 'fixtures' | 'standings' | 'br_standings' |
    'participants' | 'feed' | 'organizer'
  >('overview');
  const [joining, setJoining] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [withdrawModalOpen, setWithdrawModalOpen] = useState(false);
  const [checkingIn, setCheckingIn] = useState(false);
  const [activeMatch, setActiveMatch] = useState<Match | null>(null);
  const [myParticipant, setMyParticipant] = useState<Participant | null>(null);
  const [isOrganizer, setIsOrganizer] = useState(false);
  const [myStaffRole, setMyStaffRole] = useState<string | null>(null);
  const [brConfig, setBRConfig] = useState<BRScoringConfig | null>(null);
  const [brModalOpen, setBRModalOpen] = useState(false);
  const [inGameUsername, setInGameUsername] = useState('');
  const [showIGNModal, setShowIGNModal] = useState(false);
  const realtimeRef = useRef<ReturnType<typeof supabase.channel> | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);

    const [tRes, pRes, rRes, mRes, postRes, fRes, sRes, brRes] = await Promise.all([
      supabase.from('tournaments')
        .select('*, games(id, name, icon, logo_url)')
        .eq('id', id).single(),
      supabase.from('tournament_participants')
        .select('*, profiles(username, avatar_url)')
        .eq('tournament_id', id)
        .neq('status', 'withdrawn')
        .order('joined_at'),
      supabase.from('tournament_rounds')
        .select('*').eq('tournament_id', id)
        .order('round_number'),
      supabase.from('matches')
        .select('*, player1:profiles!player1_id(username, avatar_url), player2:profiles!player2_id(username, avatar_url), winner:profiles!winner_id(username)')
        .eq('tournament_id', id)
        .order('match_number'),
      supabase.from('tournament_posts')
        .select('*, profiles(username, avatar_url)')
        .eq('tournament_id', id)
        .order('created_at', { ascending: false })
        .limit(30),
      supabase.from('tournament_fixtures')
        .select('*, home_participant:profiles!home_participant_id(username, avatar_url), away_participant:profiles!away_participant_id(username, avatar_url)')
        .eq('tournament_id', id)
        .order('round').order('match_number'),
      supabase.from('tournament_standings')
        .select('*, participant:profiles!participant_id(username, avatar_url)')
        .eq('tournament_id', id)
        .order('points', { ascending: false })
        .order('goal_difference', { ascending: false }),
      supabase.from('tournament_br_standings')
        .select('*, participant:profiles!participant_id(username, avatar_url)')
        .eq('tournament_id', id)
        .order('total_kills', { ascending: false }),
    ]);

    if (tRes.error) { toast.error('Tournament not found'); navigate('/tournaments'); return; }
    setTournament(tRes.data as TournamentFull);

    // Load BR scoring config
    const { data: brConfigData } = await supabaseUntyped
      .from('br_scoring_configs')
      .select('*')
      .eq('tournament_id', id)
      .maybeSingle();
    if (brConfigData) {
      setBRConfig({
        kill_points: brConfigData.kill_points,
        placement_points: brConfigData.placement_points,
        preset_name: brConfigData.preset_name ?? null,
        game_mode: brConfigData.game_mode ?? null,
        games_per_session: brConfigData.games_per_session ?? 4,
      });
    }
    setParticipants((pRes.data as Participant[]) ?? []);
    setRounds((rRes.data as Round[]) ?? []);
    setMatches((mRes.data as Match[]) ?? []);
    setPosts((postRes.data as TournPost[]) ?? []);

    // Transform fixtures data
    const rawFixtures = fRes.data ?? [];
    setFixtures(rawFixtures.map((f: Record<string, unknown>) => ({
      id: f.id as string,
      round: f.round as number,
      match_number: f.match_number as number,
      home_participant_id: f.home_participant_id as string,
      away_participant_id: f.away_participant_id as string,
      home_score: f.home_score as number | null,
      away_score: f.away_score as number | null,
      winner_id: f.winner_id as string | null,
      status: f.status as Fixture['status'],
      scheduled_at: f.scheduled_at as string,
      is_walkover: (f.is_walkover as boolean) ?? false,
      home_participant: f.home_participant as { username: string; avatar_url: string | null } | null,
      away_participant: f.away_participant as { username: string; avatar_url: string | null } | null,
    })));

    // Transform standings data
    const rawStandings = sRes.data ?? [];
    setStandings(rawStandings.map((s: Record<string, unknown>) => ({
      participant_id: s.participant_id as string,
      username: (s.participant as { username: string })?.username ?? 'Unknown',
      avatar_url: (s.participant as { avatar_url: string | null })?.avatar_url ?? null,
      played: s.played as number,
      won: s.won as number,
      drawn: s.drawn as number,
      lost: s.lost as number,
      goals_for: s.goals_for as number,
      goals_against: s.goals_against as number,
      goal_difference: s.goal_difference as number,
      points: s.points as number,
      form: (s.form as string[]) ?? [],
    })));

    // Transform battle royale standings
    const rawBR = brRes.data ?? [];
    setBRStandings(rawBR.map((s: Record<string, unknown>) => {
      const mp = (s.matches_played as number) || 0;
      const tp = (s.total_placements as number) || 0;
      return {
        participant_id: s.participant_id as string,
        username: (s.participant as { username: string })?.username ?? 'Unknown',
        avatar_url: (s.participant as { avatar_url: string | null })?.avatar_url ?? null,
        matches_played: mp,
        total_kills: (s.total_kills as number) || 0,
        placement_points: (s.placement_points as number) || 0,
        total_points: ((s.total_kills as number) || 0) + ((s.placement_points as number) || 0),
        chicken_dinners: (s.chicken_dinners as number) || 0,
        avg_placement: mp > 0 ? Math.round(tp / mp) : 0,
      };
    }));

    let isStaff = false;
    if (user) {
      const mine = (pRes.data as Participant[])?.find(p => p.user_id === user.id) ?? null;
      setMyParticipant(mine);

      // Check organizer/staff role
      const tData = tRes.data as { created_by: string | null };
      const isOwner = tData?.created_by === user.id;
      const { data: staffRow } = await supabase
        .from('tournament_staff').select('role')
        .eq('tournament_id', id).eq('user_id', user.id)
        .maybeSingle();
      const { data: profileRow } = await supabase
        .from('profiles').select('role').eq('id', user.id).single();
      const profileRole = (profileRow as { role?: string } | null)?.role ?? '';
      const isAdmin = ['ADMIN','MODERATOR','SUPER_ADMIN'].includes(profileRole);
      isStaff = isOwner || !!staffRow || isAdmin;
      setIsOrganizer(isStaff);
      setMyStaffRole(isOwner ? 'host' : ((staffRow as { role?: string } | null)?.role ?? (isAdmin ? 'admin' : null)));
    }

    // Fetch fraud flags only for tournament staff/admins (table is staff-only)
    if (isStaff) {
      const { data: fraudData } = await supabase
        .from('fraud_flags')
        .select('*')
        .eq('tournament_id', id)
        .order('created_at', { ascending: false });

      const typedFraudFlags = (fraudData ?? []) as FraudFlag[];
      setFraudFlags(typedFraudFlags);

      // Calculate risk score from flags
      const calculatedRisk = typedFraudFlags.reduce((score, flag) => {
        const severityWeight = { low: 10, medium: 30, high: 50 }[flag.severity] || 10;
        return score + severityWeight;
      }, 0);
      setFraudRisk(Math.min(calculatedRisk, 100));
    } else {
      setFraudFlags([]);
      setFraudRisk(0);
    }

    setLoading(false);
  }, [id, user, navigate]);

  useEffect(() => { load(); }, [load]);

  // ── Realtime subscription ────────────────────────────────────────────────
  useEffect(() => {
    if (!id) return;
    const channel = supabase.channel(`tournament_${id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'matches', filter: `tournament_id=eq.${id}` }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tournament_rounds', filter: `tournament_id=eq.${id}` }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tournament_participants', filter: `tournament_id=eq.${id}` }, load)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'tournament_posts', filter: `tournament_id=eq.${id}` }, load)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'tournaments', filter: `id=eq.${id}` }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'matches', filter: `tournament_id=eq.${id}` }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tournament_fixtures', filter: `tournament_id=eq.${id}` }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tournament_standings', filter: `tournament_id=eq.${id}` }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'br_game_results', filter: `tournament_id=eq.${id}` }, load)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tournament_room_codes', filter: `tournament_id=eq.${id}` }, load)
      .subscribe();
    realtimeRef.current = channel;
    return () => { supabase.removeChannel(channel); };
  }, [id, load]);

  const handleJoin = async () => {
    if (!isAuthenticated || !user) { toast.error('Sign in to join tournaments'); return; }
    if (!tournament) return;
    if (tournament.entry_fee > 0 && !showIGNModal) { setShowIGNModal(true); return; }
    setJoining(true);
    try {
      // One atomic server-side call: validates window + capacity, charges the fee,
      // registers (or re-registers after a withdrawal). Nothing is trusted from the client.
      const { error } = await supabaseUntyped.rpc('join_tournament', {
        p_tournament_id: tournament.id,
        p_in_game_username: inGameUsername.trim() || null,
      });
      if (error) {
        if (error.message === 'Already registered') toast.info('Already registered!');
        else throw new Error(error.message);
      } else {
        toast.success('Registered! Check in before the tournament starts. 🎮');
        setShowIGNModal(false); setInGameUsername('');
        load();
      }
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Failed'); }
    setJoining(false);
  };

  const handleCheckIn = async () => {
    if (!user || !tournament) return;
    setCheckingIn(true);
    const { error } = await supabaseUntyped.rpc('tournament_check_in', { p_tournament_id: tournament.id });
    if (error) toast.error(error.message);
    else { toast.success('Checked in! ✅'); load(); }
    setCheckingIn(false);
  };

  const handleWithdraw = async () => {
    if (!user || !tournament) return;
    setWithdrawing(true);
    try {
      const { data, error } = await supabaseUntyped.rpc('withdraw_from_tournament', {
        p_tournament_id: tournament.id,
      });
      if (error) {
        const msg: string = error.message ?? '';
        if (msg.includes('not registered') || msg.includes('not found'))
          toast.error('Registration not found.');
        else if (msg.includes('completed'))
          toast.error('Tournament is already completed.');
        else if (msg.includes('already withdrawn'))
          toast.error('Already withdrawn from this tournament.');
        else
          toast.error(msg || 'Withdrawal failed. Please try again.');
      } else {
        const result = data as { refunded: number; walkovers_awarded: number; bracket_generated: boolean };
        if (result?.walkovers_awarded > 0)
          toast.success(`Withdrawn. ${result.walkovers_awarded} opponent${result.walkovers_awarded > 1 ? 's' : ''} received walkover wins.`);
        else if (result?.refunded > 0)
          toast.success(`Withdrawn and ${result.refunded} PP refunded.`);
        else
          toast.success('Successfully withdrawn from tournament.');
        setWithdrawModalOpen(false);
        setMyParticipant(null);
        load();
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Withdrawal failed.');
    }
    setWithdrawing(false);
  };

  if (loading) return (
    <div className="min-h-screen pt-24 pb-16">
      {/* Header Skeleton */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-6">
        <div className="h-4 w-24 bg-white/10 rounded animate-pulse mb-4" />
        <div className="flex flex-col sm:flex-row gap-5 mb-8">
          <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-white/10 animate-pulse" />
          <div className="flex-1 space-y-3">
            <div className="h-3 w-24 bg-white/10 rounded animate-pulse" />
            <div className="h-8 w-64 bg-white/10 rounded animate-pulse" />
            <div className="h-3 w-48 bg-white/10 rounded animate-pulse" />
          </div>
        </div>
        {/* Tabs Skeleton */}
        <div className="flex gap-2 mb-6">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-10 w-24 bg-white/10 rounded-lg animate-pulse" />
          ))}
        </div>
        {/* Content Skeleton */}
        <div className="space-y-4">
          <div className="h-48 bg-white/5 rounded-xl animate-pulse" />
          <div className="h-48 bg-white/5 rounded-xl animate-pulse" />
        </div>
      </div>
    </div>
  );

  if (!tournament) return null;

  const checkedIn = participants.filter(p => p.status === 'checked_in').length;
  const myMatch = matches.find(m =>
    (m.player1_id === user?.id || m.player2_id === user?.id) &&
    ['scheduled', 'in_progress', 'awaiting_proof'].includes(m.status)
  );

  const STATUS_META = {
    upcoming : { label: 'Upcoming',   color: 'text-blue-400',   bg: 'bg-blue-500/15  border-blue-500/25'  },
    ongoing  : { label: 'Live',       color: 'text-green-400',  bg: 'bg-green-500/15 border-green-500/25' },
    completed: { label: 'Completed',  color: 'text-white/60',   bg: 'bg-white/[0.08]      border-border'     },
    cancelled: { label: 'Cancelled',  color: 'text-red-400',    bg: 'bg-red-500/12   border-red-500/25'   },
  }[tournament.status] ?? { label: tournament.status, color: 'text-white/60', bg: 'bg-white/[0.08] border-border' };

  // Game-type detection
  const gameName = tournament.games?.name?.toLowerCase() ?? '';
  const isBRGame = ['pubg', 'bgmi', 'free fire', 'cod', 'call of duty'].some(g => gameName.includes(g));
  const tFamily = (tournament as unknown as { tournament_family?: string }).tournament_family ?? '';
  const isBRTournament = tFamily === 'battle_royale' || (isBRGame && brConfig !== null);

  // Tournament structure detection
  const tType = (tournament as unknown as { tournament_type?: string }).tournament_type ?? '';
  const bType = tournament.bracket_generated ? 'bracket' : '';
  const isBracketTournament =
    tType.includes('elimination') || bType === 'bracket' ||
    rounds.length > 0 || matches.length > 0;

  const TABS = [
    { id: 'overview',     label: 'Overview',   icon: Info       },
    ...(isBracketTournament && (rounds.length > 0 || matches.length > 0)
        ? [{ id: 'bracket', label: 'Bracket', icon: Trophy }] : []),
    ...(fixtures.length > 0
        ? [{ id: 'fixtures', label: 'Fixtures', icon: Calendar }] : []),
    ...(standings.length > 0
        ? [{ id: 'standings', label: 'Standings', icon: Trophy }] : []),
    ...(brStandings.length > 0 || isBRTournament || isBRGame
        ? [{ id: 'br_standings', label: isBRTournament ? 'Rankings' : 'BR Standings', icon: Target }] : []),
    { id: 'participants', label: 'Players',     icon: Users      },
    { id: 'feed',         label: 'Live Feed',   icon: Bell       },
    ...(isOrganizer
        ? [{ id: 'organizer', label: 'Manage', icon: Settings }] : []),
  ] as { id: typeof tab; label: string; icon: typeof Info }[];

  return (
    <div className="min-h-screen pt-20 sm:pt-24 pb-16">
      {/* ── Header ── */}
      <div className="relative overflow-hidden mb-0"
        style={{ background: 'linear-gradient(180deg, rgba(6,182,212,0.07) 0%, transparent 100%)' }}>
        <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-6 pb-0">
          <Link to="/tournaments" className="inline-flex items-center gap-1.5 text-xs text-white/60 hover:text-white/70 mb-4 transition-colors">
            <ArrowLeft className="w-3.5 h-3.5" />Tournaments
          </Link>

          <div className="flex flex-col sm:flex-row sm:items-start gap-5 mb-6">
            {/* Game logo */}
            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl overflow-hidden border border-border flex-shrink-0 bg-white/5">
              {resolveGameImage(tournament.games?.name ?? '', tournament.games?.logo_url)
                ? <img src={resolveGameImage(tournament.games?.name ?? '', tournament.games?.logo_url)!} alt={tournament.games?.name} className="w-full h-full object-cover" />
                : <div className="w-full h-full flex items-center justify-center text-4xl">{tournament.games?.icon ?? '🎮'}</div>}
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap mb-2">
                <span className={`text-[11px] px-2.5 py-1 rounded-full border font-bold ${STATUS_META.bg} ${STATUS_META.color}`}>
                  {tournament.status === 'ongoing' && <span className="w-1.5 h-1.5 rounded-full bg-green-400 inline-block mr-1.5 animate-pulse" />}
                  {STATUS_META.label}
                </span>
                {tournament.easy_mode && <span className="text-[11px] px-2.5 py-1 rounded-full border font-bold bg-yellow-500/15 border-yellow-500/25 text-yellow-400">⚡ Easy Mode</span>}
                {tournament.games && <span className="text-[11px] text-white/60">{tournament.games.icon} {tournament.games.name}</span>}
              </div>
              <h1 className="font-orbitron text-2xl sm:text-3xl font-black text-white mb-2 leading-tight">{tournament.name}</h1>
              {/* Fraud Risk Indicator - visible to all when risk exists, or admins always */}
              {fraudRisk > 0 && (
                <div className={`mb-2 flex items-center gap-2 text-xs px-3 py-1.5 rounded-lg border ${
                  fraudRisk >= 70 ? 'bg-red-500/15 border-red-500/30 text-red-400' :
                  fraudRisk >= 40 ? 'bg-orange-500/15 border-orange-500/30 text-orange-400' :
                  'bg-yellow-500/15 border-yellow-500/30 text-yellow-400'
                }`}>
                  <Flag className="w-3.5 h-3.5" />
                  <span className="font-semibold">Risk: {fraudRisk}/100</span>
                  {fraudFlags.length > 0 && (
                    <span className="text-white/50">({fraudFlags.length} flag{fraudFlags.length !== 1 ? 's' : ''})</span>
                  )}
                </div>
              )}
              <div className="flex flex-wrap gap-4 text-xs text-white/60">
                <span className="flex items-center gap-1.5"><Calendar className="w-3.5 h-3.5" />{format(new Date(tournament.date), 'MMM d, yyyy HH:mm')}</span>
                <span className="flex items-center gap-1.5"><Users className="w-3.5 h-3.5" />{tournament.current_players}/{tournament.max_players} players</span>
                {tournament.entry_fee > 0 && <span className="flex items-center gap-1.5"><Zap className="w-3.5 h-3.5 text-yellow-400" />Entry: {tournament.entry_fee} PP</span>}
                <span className="flex items-center gap-1.5"><Trophy className="w-3.5 h-3.5 text-yellow-400" />Prize: {tournament.prize_amount > 0 ? `${tournament.prize_amount} PP` : tournament.prize_pool}</span>
              </div>
            </div>

            {/* Join / check-in CTA */}
            <div className="flex-shrink-0 flex flex-col gap-2 sm:min-w-[160px]">
              {!myParticipant && tournament.status === 'upcoming' && (
                <button onClick={handleJoin} disabled={joining || tournament.current_players >= tournament.max_players}
                  className="w-full py-3 px-5 rounded-2xl bg-primary text-white font-bold text-sm hover:opacity-90 transition-all disabled:opacity-50 flex items-center justify-center gap-2">
                  {joining ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
                  {tournament.current_players >= tournament.max_players ? 'Tournament Full' : `Join${tournament.entry_fee > 0 ? ` (${tournament.entry_fee} PP)` : ' Free'}`}
                </button>
              )}
              {myParticipant?.status === 'joined' && (
                <button onClick={handleCheckIn} disabled={checkingIn}
                  className="w-full py-3 px-5 rounded-2xl bg-green-600 text-white font-bold text-sm hover:opacity-90 transition-all flex items-center justify-center gap-2">
                  {checkingIn ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserCheck className="w-4 h-4" />}Check In
                </button>
              )}
              {myParticipant?.status === 'checked_in' && (
                <div className="py-3 px-5 rounded-2xl bg-green-500/15 border border-green-500/25 text-green-400 text-sm font-bold text-center flex items-center justify-center gap-2">
                  <CheckCircle className="w-4 h-4" />Ready ✓
                </div>
              )}
              {/* Withdraw button — shown when registered + tournament not completed/cancelled */}
              {myParticipant && ['joined', 'checked_in'].includes(myParticipant.status ?? '') &&
               ['upcoming', 'ongoing'].includes(tournament.status) && (
                <button onClick={() => setWithdrawModalOpen(true)} disabled={withdrawing}
                  className="w-full py-2.5 px-4 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-xs font-semibold hover:bg-red-500/20 transition-all flex items-center justify-center gap-1.5">
                  {withdrawing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserX className="w-3.5 h-3.5" />}
                  Withdraw
                </button>
              )}
              {myMatch && (
                <button onClick={() => { setActiveMatch(myMatch); setTab('bracket'); }}
                  className="w-full py-2.5 px-4 rounded-xl bg-yellow-500/15 border border-yellow-500/25 text-yellow-400 text-xs font-bold hover:bg-yellow-500/25 transition-all flex items-center justify-center gap-1.5 animate-pulse">
                  <Sword className="w-3.5 h-3.5" />Your Match Awaits!
                </button>
              )}
            </div>
          </div>

          {/* Winner banner */}
          {tournament.status === 'completed' && tournament.winner && (
            <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
              className="mb-6 p-5 rounded-2xl bg-foreground/[0.04] border border-yellow-500/25 text-center">
              <Crown className="w-8 h-8 text-yellow-400 mx-auto mb-2" />
              <p className="font-orbitron font-black text-xl text-white mb-1">🏆 {tournament.winner}</p>
              <p className="text-sm text-white/50">Tournament Champion</p>
              {tournament.runner_up && <p className="text-xs text-white/60 mt-1">🥈 Runner-up: {tournament.runner_up}</p>}
            </motion.div>
          )}

          {/* Progress bar */}
          {tournament.status === 'ongoing' && tournament.total_rounds && (
            <div className="mb-4 p-3 rounded-xl bg-white/[0.04] border border-border flex items-center gap-4">
              <div className="flex-1">
                <div className="flex items-center justify-between text-xs text-white/60 mb-1.5">
                  <span>Round {tournament.current_round} of {tournament.total_rounds}</span>
                  <span>{Math.round((tournament.current_round / tournament.total_rounds) * 100)}%</span>
                </div>
                <div className="h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                  <motion.div initial={{ width: 0 }} animate={{ width: `${(tournament.current_round / tournament.total_rounds) * 100}%` }}
                    transition={{ duration: 0.8 }} className="h-full rounded-full bg-primary" />
                </div>
              </div>
            </div>
          )}

          {/* Lifecycle-Adaptive Match HUD (Pre-Reg -> Check-In -> Live -> Completed) */}
          <div className="mb-5 p-3.5 rounded-2xl bg-card/85 backdrop-blur-md border border-border">
            <div className="grid grid-cols-4 gap-2 text-center">
              {[
                { key: 'register', label: 'Register',   done: !!myParticipant || tournament.status !== 'upcoming', active: !myParticipant && tournament.status === 'upcoming' },
                { key: 'checkin',  label: 'Check In',   done: myParticipant?.status === 'checked_in' || tournament.status === 'ongoing' || tournament.status === 'completed', active: myParticipant?.status === 'joined' && tournament.status === 'upcoming' },
                { key: 'live',     label: 'Live Match', done: tournament.status === 'completed', active: tournament.status === 'ongoing' },
                { key: 'verified', label: 'Verified',   done: tournament.status === 'completed', active: false },
              ].map((step, i) => (
                <div key={step.key} className="flex flex-col items-center gap-1">
                  <div className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold border transition-colors ${
                    step.done
                      ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-400'
                      : step.active
                        ? 'bg-primary text-white border-primary'
                        : 'bg-white/5 border-border text-white/45'
                  }`}>
                    {step.done ? '✓' : i + 1}
                  </div>
                  <span className={`text-[11px] font-medium truncate max-w-full ${
                    step.active ? 'text-white font-semibold' : step.done ? 'text-emerald-400' : 'text-white/50'
                  }`}>
                    {step.label}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Tab bar */}
          <div className="flex border-b border-border -mx-4 sm:-mx-6 px-4 sm:px-6 overflow-x-auto scrollbar-none">
            {TABS.map(t => (
              <button key={t.id} onClick={() => setTab(t.id)}
                className={`flex items-center gap-1.5 px-4 py-3 text-xs font-semibold whitespace-nowrap transition-all border-b-2 -mb-px ${
                  tab === t.id ? 'text-cyan-400 border-cyan-400' : 'text-white/60 border-transparent hover:text-white/70'
                }`}>
                <t.icon className="w-3.5 h-3.5" />{t.label}
                {t.id === 'feed' && posts.length > 0 && <span className="ml-1 text-[11px] bg-cyan-500/20 text-cyan-400 px-1.5 rounded-full">{posts.length}</span>}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Thumb-Zone Mobile Sticky Action Bar (portaled to body to escape PageTransition transform) */}
      {((!myParticipant && tournament.status === 'upcoming') || myParticipant?.status === 'joined' || !!myMatch) && createPortal(
        <div className="sm:hidden fixed bottom-[76px] left-3 right-3 z-40 rounded-2xl bg-card/95 backdrop-blur-xl border border-border p-2.5 shadow-float flex items-center gap-2">
          {!myParticipant && tournament.status === 'upcoming' && (
            <button type="button" onClick={handleJoin} disabled={joining || tournament.current_players >= tournament.max_players}
              className="flex-1 min-h-[44px] px-4 rounded-xl bg-primary text-white font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-50">
              {joining ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
              {tournament.current_players >= tournament.max_players ? 'Tournament Full' : `Join${tournament.entry_fee > 0 ? ` (${tournament.entry_fee} PP)` : ' Free'}`}
            </button>
          )}
          {myParticipant?.status === 'joined' && (
            <button type="button" onClick={handleCheckIn} disabled={checkingIn}
              className="flex-1 min-h-[44px] px-4 rounded-xl bg-emerald-600 text-white font-bold text-sm flex items-center justify-center gap-2">
              {checkingIn ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserCheck className="w-4 h-4" />}Check In Now
            </button>
          )}
          {myMatch && (
            <button type="button" onClick={() => { setActiveMatch(myMatch); setTab('bracket'); }}
              className="flex-1 min-h-[44px] px-4 rounded-xl bg-amber-500 text-black font-bold text-sm flex items-center justify-center gap-2">
              <Sword className="w-4 h-4" />Open My Match
            </button>
          )}
        </div>,
        document.body
      )}

      {/* ── Body ── */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-6">
        {tab === 'overview' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-5">
              {/* Stats grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { label: 'Format', val: tournament.format.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase()), icon: Trophy, color: 'text-cyan-400' },
                  { label: 'Players', val: `${tournament.current_players}/${tournament.max_players}`, icon: Users, color: 'text-purple-400' },
                  { label: 'Checked In', val: `${checkedIn}`, icon: UserCheck, color: 'text-green-400' },
                  { label: 'Prize', val: tournament.prize_amount > 0 ? `${tournament.prize_amount} PP` : tournament.prize_pool, icon: Zap, color: 'text-yellow-400' },
                ].map(s => (
                  <div key={s.label} className="p-4 rounded-2xl bg-white/[0.04] border border-border text-center">
                    <s.icon className={`w-5 h-5 mx-auto mb-2 ${s.color}`} />
                    <p className={`font-orbitron font-black text-base ${s.color}`}>{s.val}</p>
                    <p className="text-[11px] text-white/60 mt-0.5">{s.label}</p>
                  </div>
                ))}
              </div>

              {/* Timeline */}
              <div className="p-5 rounded-2xl bg-white/[0.03] border border-border space-y-3">
                <h2 className="font-orbitron font-bold text-sm text-white mb-4">Tournament Timeline</h2>
                {[
                  { label: 'Registration Closes', time: tournament.registration_closes, icon: Lock },
                  { label: 'Check-in Opens', time: tournament.check_in_open, icon: UserCheck },
                  { label: 'Check-in Closes', time: tournament.check_in_close, icon: Clock },
                  { label: 'Matches Start', time: tournament.date, icon: Play },
                ].filter(e => e.time).map((e, i) => (
                  <div key={i} className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-xl bg-white/[0.06] flex items-center justify-center flex-shrink-0">
                      <e.icon className="w-4 h-4 text-white/60" />
                    </div>
                    <div className="flex-1">
                      <p className="text-xs font-semibold text-white/70">{e.label}</p>
                      <p className="text-[11px] text-white/60">{format(new Date(e.time!), 'MMM d, HH:mm')}</p>
                    </div>
                    <span className="text-[11px] text-white/60">{formatDistanceToNow(new Date(e.time!), { addSuffix: true })}</span>
                  </div>
                ))}
                {!tournament.check_in_open && !tournament.check_in_close && (
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-xl bg-white/[0.06] flex items-center justify-center flex-shrink-0">
                      <UserCheck className="w-4 h-4 text-white/60" />
                    </div>
                    <p className="text-xs font-semibold text-white/70">No check-in required for this tournament</p>
                  </div>
                )}
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-xl bg-white/[0.06] flex items-center justify-center flex-shrink-0">
                    <Info className="w-4 h-4 text-white/60" />
                  </div>
                  <div className="flex-1">
                    <p className="text-xs font-semibold text-white/70">Result Submission</p>
                    <p className="text-[11px] text-white/60">Within 48 hours of match completion — disputes after this window may not be reviewable.</p>
                  </div>
                </div>
              </div>

              {/* Rules */}
              {tournament.rules && (
                <div className="p-5 rounded-2xl bg-white/[0.03] border border-border">
                  <h3 className="font-orbitron font-bold text-sm text-white mb-3">Rules</h3>
                  <p className="text-sm text-white/55 leading-relaxed whitespace-pre-line">{tournament.rules}</p>
                </div>
              )}
            </div>

            {/* Sidebar */}
            <div className="space-y-4">
              {/* Recent activity */}
              <div className="p-4 rounded-2xl bg-white/[0.03] border border-border">
                <h3 className="font-orbitron font-bold text-xs text-white mb-3 flex items-center gap-2">
                  <Bell className="w-3.5 h-3.5 text-cyan-400" />Latest Updates
                </h3>
                <div className="space-y-2">
                  {posts.slice(0, 4).map(p => (
                    <div key={p.id} className="p-2.5 rounded-lg bg-white/[0.04] border border-border">
                      <p className="text-xs text-white/60 line-clamp-2">{p.content}</p>
                      <p className="text-[11px] text-white/60 mt-1">{formatDistanceToNow(new Date(p.created_at), { addSuffix: true })}</p>
                    </div>
                  ))}
                  {posts.length === 0 && <p className="text-xs text-white/60 text-center py-3">No updates yet</p>}
                </div>
                {posts.length > 4 && (
                  <button onClick={() => setTab('feed')} className="mt-2 w-full text-xs text-cyan-400 hover:text-cyan-300 text-center">
                    See all {posts.length} updates →
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {tab === 'bracket' && (
          <FootballBracket rounds={rounds} matches={matches} myId={user?.id ?? null} onOpenMatch={setActiveMatch} />
        )}

        {tab === 'fixtures' && (
          fixtures.length > 0
            ? <FixtureView fixtures={fixtures} onOpenFixture={() => {}} />
            : (
              <div className="flex flex-col items-center justify-center py-16 gap-2">
                <Calendar className="w-12 h-12 text-white/60" />
                <p className="text-white/60 text-sm">Fixtures not yet available.</p>
                {isOrganizer && (
                  <p className="text-[11px] text-white/60 text-center">Use the <span className="text-amber-400">Manage</span> tab → Fixtures to generate them.</p>
                )}
              </div>
            )
        )}

        {tab === 'standings' && (
          <StandingsTable standings={standings} />
        )}

        {tab === 'participants' && (
          <ParticipantsList participants={participants} checkedInCount={checkedIn} />
        )}

        {tab === 'feed' && <LiveFeed posts={posts} />}

        {tab === 'br_standings' && (
          <div className="space-y-6">
            {/* Submit result CTA for registered participants */}
            {myParticipant && ['joined', 'checked_in'].includes(myParticipant.status ?? '') &&
             ['upcoming', 'ongoing'].includes(tournament.status) && (
              <div className="flex items-center justify-between p-4 rounded-2xl bg-orange-500/8 border border-orange-500/20">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-orange-500/15 flex items-center justify-center">
                    <Crosshair className="w-4 h-4 text-orange-400" />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-white">Submit Your Game Result</p>
                    <p className="text-[11px] text-white/60">Record kills + placement after each game</p>
                  </div>
                </div>
                <button
                  onClick={() => setBRModalOpen(true)}
                  className="px-4 py-2 rounded-xl bg-orange-600 text-white font-bold text-xs hover:opacity-90 transition-all flex items-center gap-1.5"
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  Submit Result
                </button>
              </div>
            )}

            {/* Standings table */}
            <BRStandingsTable standings={brStandings} />

            {/* Room Codes section */}
            {user && (isBRTournament || isBRGame) && (
              <div className="pt-4 border-t border-border">
                <RoomCodePanel
                  tournamentId={tournament.id}
                  canManage={false}
                  gamesPerSession={brConfig?.games_per_session ?? 4}
                />
              </div>
            )}
          </div>
        )}

        {tab === 'organizer' && isOrganizer && tournament && (
          <TournamentOrganizerPanel
            tournament={tournament as unknown as OrganizerPanelProps['tournament']}
            myRole={(myStaffRole ?? (isOrganizer ? 'host' : null)) as import('@/components/tournament/Fixtureresultmodal').StaffRole | null}
            isAdmin={isAdmin}
            fixtures={fixtures as unknown as OrganizerPanelProps['fixtures']}
            onFixturesUpdated={load}
            onTournamentStatusChange={load}
            onTournamentDeleted={() => navigate('/tournaments')}
            onTournamentEdited={load}
          />
        )}
      </div>

      {/* BR Game Result Modal */}
      {myParticipant && user && (
        <BRGameResultModal
          open={brModalOpen}
          onClose={() => setBRModalOpen(false)}
          onSubmitted={() => { setBRModalOpen(false); load(); }}
          tournamentId={tournament.id}
          participantId={myParticipant.id}
          myUserId={user.id}
          config={brConfig}
        />
      )}

      {/* IGN Modal */}
      <AnimatePresence>
        {showIGNModal && (
          <ModalShell label="Enter in-game name" onClose={() => setShowIGNModal(false)} className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
            <motion.div initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 30 }}
              className="w-full max-w-md bg-card border border-border rounded-3xl p-6 shadow-2xl">
              <h3 id="join-tournament-title" className="font-orbitron font-bold text-base text-white mb-2">Register for Tournament</h3>
              {tournament.entry_fee > 0 && (
                <p className="text-sm text-yellow-400 mb-4">Entry fee: {tournament.entry_fee} PulsePoints will be deducted.</p>
              )}
              <label className="text-xs text-white/60 uppercase tracking-wider mb-1.5 block">In-Game Username (optional)</label>
              <input value={inGameUsername} onChange={e => setInGameUsername(e.target.value)}
                placeholder={`Your ${tournament.games?.name ?? 'game'} username`}
                className="w-full bg-white/5 border border-border text-white rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-cyan-500/50 placeholder:text-white/50 mb-4" />
              <div className="flex gap-3">
                <button onClick={() => setShowIGNModal(false)} className="flex-1 py-3 rounded-xl border border-border text-white/50 text-sm hover:bg-white/5 transition-all">Cancel</button>
                <button onClick={handleJoin} disabled={joining}
                  className="flex-1 py-3 rounded-xl bg-primary text-white text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-60">
                  {joining ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}Confirm Join
                </button>
              </div>
            </motion.div>
          </ModalShell>
        )}
      </AnimatePresence>

      {/* Match action drawer */}
      <AnimatePresence>
        {activeMatch && user && (
          <ModalShell label="Match actions" onClose={() => setActiveMatch(null)}>
            <motion.div key="bd" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="fixed inset-0 z-40 bg-black/50" onClick={() => setActiveMatch(null)} />
            <MatchActionDrawer
              key="drawer" match={activeMatch} tournament={tournament} myId={user.id}
              onClose={() => setActiveMatch(null)} onRefresh={() => { load(); setActiveMatch(null); }}
            />
          </ModalShell>
        )}
      </AnimatePresence>

      {tournament && (
        <WithdrawConfirmModal
          open={withdrawModalOpen}
          onClose={() => setWithdrawModalOpen(false)}
          onConfirm={handleWithdraw}
          tournamentName={tournament.name}
          entryFee={tournament.entry_fee}
          bracketGenerated={tournament.bracket_generated}
          loading={withdrawing}
        />
      )}
    </div>
  );
}
