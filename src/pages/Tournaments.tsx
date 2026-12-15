import { isPublicTournament, isCurrentTournament } from '@/lib/tournament/publicEvents';
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Link, useNavigate } from 'react-router-dom';
import {
  Trophy, Calendar, Users, DollarSign, Clock,
  Flame, CheckCircle, Loader2, X, Info, UserCheck, Share2,
  Zap, Crown, Search,
  Swords, Globe,
  BarChart2, Hash,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { supabase, supabaseUntyped } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';
import { format, isPast, differenceInSeconds } from 'date-fns';
import { TournamentsSEO } from '@/components/SEO';
import { resolveGameImage } from '@/lib/gameImages';
import { GameQuickRail, type QuickRailGame } from '@/components/arena/GameQuickRail';
import { Shield } from 'lucide-react';

function formatPrizeDisplay(raw: string | number | null | undefined): string {
  const s = String(raw ?? '').trim();
  if (!s) return '0 PP';
  if (/^\d+(\.\d+)?$/.test(s)) return `${Number(s).toLocaleString()} PP`;
  return s;
}
import { awardXpAndNotify } from '@/hooks/useLevelUp';
import { PlayerNextStepCard } from '@/components/player/PlayerNextStepCard';
import { LiveNowStrip } from '@/components/player/LiveNowStrip';
import { userMessage } from '@/lib/userMessage';

// ── Types ─────────────────────────────────────────────────────────────────────
type TStatus = 'upcoming' | 'ongoing' | 'completed' | 'cancelled';

function isExpired(t: Tournament): boolean {
  return t.end_date != null && new Date(t.end_date) < new Date();
}

type Tournament = {
  id: string; name: string; game_id: string; status: TStatus;
  date: string; end_date: string | null; prize_pool: string; max_players: number; current_players: number;
  duration: string; winner: string | null; description: string | null;
  rules: string | null; entry_fee: string | null; created_at: string;
  games: { name: string; icon: string; image_url: string | null } | null;
};


// ── Helpers ───────────────────────────────────────────────────────────────────
function gameGradient(name = '') {
  const lc = name.toLowerCase();
  if (lc.includes('efootball') || lc.includes('fifa') || lc.includes('ea fc')) return 'from-emerald-600 via-green-500 to-teal-400';
  if (lc.includes('pubg')) return 'from-amber-600 via-yellow-500 to-orange-400';
  if (lc.includes('free fire')) return 'from-red-600 via-orange-500 to-yellow-400';
  if (lc.includes('cod') || lc.includes('duty')) return 'from-sky-600 via-blue-500 to-cyan-400';
  if (lc.includes('fortnite')) return 'from-violet-600 via-purple-500 to-pink-400';
  if (lc.includes('mobile legends')) return 'from-amber-500 via-orange-500 to-red-500';
  return 'from-cyan-600 via-purple-500 to-pink-400';
}

function prizeNumber(raw: string): number {
  const n = parseFloat(raw.replace(/[^0-9.]/g, ''));
  return isNaN(n) ? 0 : n;
}

// ── Animated counter ──────────────────────────────────────────────────────────
function AnimatedNumber({ value, suffix = '' }: { value: number; suffix?: string }) {
  const [display, setDisplay] = useState(0);
  useEffect(() => {
    let frame: number;
    const start = performance.now();
    const dur = 1200;
    const animate = (now: number) => {
      const p = Math.min((now - start) / dur, 1);
      setDisplay(Math.round((1 - Math.pow(1 - p, 3)) * value));
      if (p < 1) frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <>{display.toLocaleString()}{suffix}</>;
}

// ── Countdown timer ───────────────────────────────────────────────────────────
function Countdown({ to }: { to: string }) {
  const [secs, setSecs] = useState(Math.max(0, differenceInSeconds(new Date(to), new Date())));
  useEffect(() => {
    const id = setInterval(() => setSecs(Math.max(0, differenceInSeconds(new Date(to), new Date()))), 1000);
    return () => clearInterval(id);
  }, [to]);
  if (secs <= 0) return <span className="text-green-400 font-bold font-orbitron text-sm">STARTING NOW</span>;
  const d = Math.floor(secs / 86400), h = Math.floor((secs % 86400) / 3600),
    m = Math.floor((secs % 3600) / 60), s = secs % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    <div className="flex items-center gap-1 font-orbitron text-sm">
      {d > 0 && <><span className="text-white font-black">{d}</span><span className="text-white/60 text-xs">d</span><span className="text-white/60 mx-0.5">:</span></>}
      <span className="text-cyan-400 font-black">{pad(h)}</span><span className="text-white/60 text-xs">h</span>
      <span className="text-white/60 mx-0.5">:</span>
      <span className="text-cyan-400 font-black">{pad(m)}</span><span className="text-white/60 text-xs">m</span>
      <span className="text-white/60 mx-0.5">:</span>
      <span className="text-purple-400 font-black">{pad(s)}</span><span className="text-white/60 text-xs">s</span>
    </div>
  );
}

// ── Status pill ───────────────────────────────────────────────────────────────
function StatusPill({ status }: { status: TStatus }) {
  if (status === 'ongoing') return (
    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-red-500/20 border border-red-500/40 text-red-400 text-xs font-bold">
      <span className="w-1.5 h-1.5 rounded-full bg-red-400 animate-pulse" />LIVE
    </span>
  );
  if (status === 'upcoming') return (
    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-cyan-500/20 border border-cyan-500/40 text-cyan-400 text-xs font-bold">
      <Calendar className="w-3 h-3" />UPCOMING
    </span>
  );
  return (
    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-green-500/20 border border-green-500/40 text-green-400 text-xs font-bold">
      <CheckCircle className="w-3 h-3" />COMPLETED
    </span>
  );
}

// ── Skeleton ──────────────────────────────────────────────────────────────────
function TSkel() {
  return (
    <div className="gaming-card overflow-hidden">
      <div className="h-44 bg-white/5 animate-pulse" />
      <div className="p-5 space-y-3">
        <div className="h-4 bg-white/[0.08] rounded w-3/4 animate-pulse" />
        <div className="grid grid-cols-2 gap-2">{[1,2,3,4].map(i=><div key={i} className="h-3 bg-white/5 rounded animate-pulse"/>)}</div>
        <div className="h-1.5 bg-white/5 rounded animate-pulse" />
        <div className="h-9 bg-white/5 rounded-xl animate-pulse" />
      </div>
    </div>
  );
}

// ── Hall of Fame ──────────────────────────────────────────────────────────────
function HallOfFame({ completed }: { completed: Tournament[] }) {
  const winners = completed.filter(t => t.winner).slice(0, 6);
  if (!winners.length) return null;
  return (
    <motion.section initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }}
      className="max-w-7xl mx-auto px-4 sm:px-6 mt-20 content-section">
      <div className="flex items-center gap-3 mb-8">
        <div className="w-10 h-10 rounded-xl bg-yellow-500/20 border border-yellow-500/30 flex items-center justify-center">
          <Crown className="w-5 h-5 text-yellow-400" />
        </div>
        <div>
          <h2 className="font-orbitron text-2xl font-bold">Hall of Fame</h2>
          <p className="text-sm text-muted-foreground">Champions who conquered the arena</p>
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {winners.map((t, i) => (
          <motion.div key={t.id} initial={{ opacity: 0, scale: 0.95 }} whileInView={{ opacity: 1, scale: 1 }}
            viewport={{ once: true }} transition={{ delay: i * 0.08 }}
            className="relative gaming-card p-5 overflow-hidden group cursor-pointer">
            <div className={`absolute inset-0 bg-gradient-to-br ${gameGradient(t.games?.name)} opacity-5 group-hover:opacity-10 transition-opacity`} />
            <div className="absolute top-3 right-3 text-3xl opacity-10 group-hover:opacity-20 transition-opacity">🏆</div>
            <div className="relative z-10">
              <div className="flex items-center gap-2 mb-3">
                <span className="text-2xl">{t.games?.icon ?? '🎮'}</span>
                <div>
                  <p className="text-[11px] text-muted-foreground">{t.games?.name}</p>
                  <p className="text-xs text-white/60">{format(new Date(t.created_at), 'yyyy')}</p>
                </div>
              </div>
              <h3 className="font-orbitron font-bold text-sm mb-2 line-clamp-2">{t.name}</h3>
              <div className="flex items-center gap-2 p-2.5 rounded-xl bg-yellow-500/10 border border-yellow-500/20">
                <Crown className="w-4 h-4 text-yellow-400 flex-shrink-0" />
                <span className="font-bold text-yellow-400 text-sm truncate">{t.winner}</span>
              </div>
              <div className="flex items-center gap-4 mt-3 text-xs text-muted-foreground">
                <span className="flex items-center gap-1"><DollarSign className="w-3 h-3 text-yellow-500/60" />{t.prize_pool}</span>
                <span className="flex items-center gap-1"><Users className="w-3 h-3" />{t.current_players} players</span>
              </div>
            </div>
          </motion.div>
        ))}
      </div>
    </motion.section>
  );
}

// ── Tournament card ───────────────────────────────────────────────────────────
function TournamentCard({ t, isReg, onOpen, onRegister, onWithdraw, onShare, registering }: {
  t: Tournament; isReg: boolean;
  onOpen: () => void; onRegister: () => void; onWithdraw: () => void; onShare: () => void;
  registering: boolean;
}) {
  const gameName = t.games?.name ?? 'Unknown';
  const gameIcon = t.games?.icon ?? '🎮';
  const gameImg  = resolveGameImage(gameName, t.games?.image_url);
  const pct      = Math.round((t.current_players / t.max_players) * 100);
  const isFull   = t.current_players >= t.max_players;

  return (
    <motion.div layout initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.96 }}>
      <div className="gaming-card overflow-hidden h-full flex flex-col group">
        {/* Banner */}
        <div className={`relative h-44 bg-gradient-to-br ${gameGradient(gameName)} cursor-pointer overflow-hidden`} onClick={onOpen}>
          {gameImg && <img src={gameImg} alt={gameName} className="absolute inset-0 w-full h-full object-cover opacity-55 group-hover:scale-105 transition-transform duration-500" />}
          <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/35 to-black/15" />

          <div className="absolute top-3 left-3 flex items-center gap-1.5">
            <StatusPill status={t.status} />
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/55 backdrop-blur-sm border border-white/15 text-[11px] font-medium text-sky-300">
              <Shield className="w-3 h-3" />Verified
            </span>
          </div>
          <button type="button" aria-label={`Share ${t.name}`} onClick={e => { e.stopPropagation(); onShare(); }}
            className="absolute top-2.5 right-2.5 w-10 h-10 rounded-xl bg-black/50 hover:bg-black/75 flex items-center justify-center text-white/80 hover:text-white transition-all backdrop-blur-sm">
            <Share2 className="w-4 h-4" />
          </button>
          {isReg && (
            <div className="absolute bottom-3 right-3">
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-green-500/20 border border-green-500/30 text-green-400 text-[11px] font-bold">
                <UserCheck className="w-2.5 h-2.5" />YOU'RE IN
              </span>
            </div>
          )}
          <div className="absolute bottom-3 left-3 flex items-center gap-2">
            <span className="text-3xl drop-shadow-lg">{gameIcon}</span>
            <div>
              <p className="text-white font-bold text-sm leading-none drop-shadow">{t.name}</p>
              <p className="text-white/60 text-xs mt-0.5">{gameName}</p>
            </div>
          </div>
          {t.status === 'upcoming' && !isPast(new Date(t.date)) && (
            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2">
              <div className="bg-black/60 backdrop-blur-sm rounded-2xl px-3 py-2 text-center border border-border">
                <p className="text-[11px] text-white/60 uppercase tracking-widest mb-1">Starts In</p>
                <Countdown to={t.date} />
              </div>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="p-5 flex-1 flex flex-col">
          <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground mb-4">
            {[
              { icon: Trophy,     val: formatPrizeDisplay(t.prize_pool), color: 'text-amber-400', bold: true },
              { icon: Calendar,   val: format(new Date(t.date), 'MMM d, yyyy'), color: 'text-sky-400', bold: false },
              { icon: Users,      val: `${t.current_players}/${t.max_players} slots`, color: 'text-purple-400', bold: false },
              { icon: Clock,      val: t.duration || 'Single day', color: 'text-white/70', bold: false },
            ].map(({ icon: Icon, val, color, bold }, i) => (
              <div key={i} className="flex items-center gap-1.5 bg-white/[0.04] border border-white/[0.05] rounded-lg px-2.5 py-2">
                <Icon className={`w-3.5 h-3.5 ${color} flex-shrink-0`} />
                <span className={`truncate tabular-nums ${bold ? 'font-bold text-amber-300' : ''}`}>{val}</span>
              </div>
            ))}
          </div>

          <div className="mb-4">
            <div className="flex justify-between text-[11px] mb-1.5">
              <span className="text-muted-foreground">Slots filled</span>
              <span className={isFull ? 'text-red-400 font-bold' : 'text-white/50'}>{isFull ? 'FULL' : `${pct}%`}</span>
            </div>
            <div className="h-1.5 rounded-full bg-white/5 overflow-hidden">
              <motion.div className={`h-full rounded-full ${isFull ? 'bg-red-500' : 'bg-primary'}`}
                initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ duration: 0.8, delay: 0.2 }} />
            </div>
          </div>

          {t.winner && (
            <div className="mb-3 flex items-center gap-2 p-2.5 rounded-xl bg-yellow-500/10 border border-yellow-500/20">
              <Trophy className="w-4 h-4 text-yellow-400 flex-shrink-0" />
              <span className="text-yellow-400 font-bold text-xs truncate">🏆 {t.winner}</span>
            </div>
          )}

          <div className="flex gap-2 mt-auto pt-1">
            <Button asChild size="sm" variant="outline" className="border-border text-white/75 hover:bg-white/5 hover:text-white text-xs h-10 gap-1.5">
              <Link to={`/tournaments/${t.id}`}>
                <Info className="w-3.5 h-3.5" />Details
              </Link>
            </Button>
            {t.status === 'upcoming' && !isReg && (
              <Button size="sm" disabled={registering || isFull}
                className="flex-1 bg-primary text-white text-xs h-10 gap-1.5 font-bold"
                onClick={onRegister}>
                {registering ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-3.5 h-3.5" />}
                {isFull ? 'Full' : 'Register'}
              </Button>
            )}
            {t.status === 'upcoming' && isReg && (
              <Button size="sm" variant="outline" className="flex-1 border-red-500/25 text-red-400 hover:bg-red-500/8 text-xs h-9" onClick={onWithdraw}>
                Withdraw
              </Button>
            )}
            {t.status === 'ongoing' && (
              <Button size="sm" className="flex-1 bg-red-500/15 border border-red-500/30 text-red-400 hover:bg-red-500/25 text-xs h-9 gap-1.5" onClick={onOpen}>
                <Flame className="w-3.5 h-3.5 animate-pulse" />View Live
              </Button>
            )}
            {t.status === 'completed' && (
              <Button size="sm" variant="outline" className="flex-1 border-border text-white/60 text-xs h-9 gap-1.5" onClick={onOpen}>
                <BarChart2 className="w-3.5 h-3.5" />Results
              </Button>
            )}
          </div>
        </div>
      </div>
    </motion.div>
  );
}

// ── MAIN COMPONENT ────────────────────────────────────────────────────────────
export function Tournaments(): React.ReactElement {
  const { user, isAuthenticated } = useAuth();
  const navigate = useNavigate();

  const [tournaments, setTournaments]     = useState<Tournament[]>([]);
  const [loading, setLoading]             = useState(true);
  const [fetchError, setFetchError]       = useState('');
  const [activeFilter, setActiveFilter]   = useState<'all' | TStatus>('all');
  const [selectedGameId, setSelectedGameId] = useState<string>('all');
  const [railGames, setRailGames]         = useState<QuickRailGame[]>([]);
  const [search, setSearch]               = useState('');
  const [registering, setRegistering]     = useState(false);
  const [myRegs, setMyRegs]               = useState<Set<string>>(new Set());
  const [heroIdx, setHeroIdx]             = useState(0);

  // ── Load data ─────────────────────────────────────────────────────────────
  const load = useCallback(async () => {
    setLoading(true); setFetchError('');
    // Auto-expire tournaments whose end_date has passed (only when authenticated; anon lacks EXECUTE)
    if (isAuthenticated) {
      await supabaseUntyped.rpc('auto_expire_tournaments');
    }
    const [{ data, error }, gRes] = await Promise.all([
      supabase.from('tournaments').select('*, games(name, icon, image_url)').order('date', { ascending: false }),
      supabase.from('games').select('id, name, icon, image_url').order('featured', { ascending: false }).order('player_count', { ascending: false }).limit(12),
    ]);
    if (error) setFetchError(error.message);
    else setTournaments(((data as Tournament[]) ?? []).filter(isPublicTournament).filter(t =>
      (t.status !== 'ongoing' && t.status !== 'upcoming') || isCurrentTournament(t),
    ));
    if (gRes.data) setRailGames(gRes.data as unknown as QuickRailGame[]);
    setLoading(false);
  }, [isAuthenticated]);

  const loadMyRegs = useCallback(async () => {
    if (!user) return;
    const { data } = await supabase.from('tournament_participants').select('tournament_id')
      .eq('user_id', user.id).neq('status', 'withdrawn');
    if (data) setMyRegs(new Set(data.map((r: { tournament_id: string }) => r.tournament_id)));
  }, [user]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-on-mount; the loader owns its loading flag because retry/refresh reuse it
  useEffect(() => { load(); }, [load]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-on-mount; the loader owns its loading flag because retry/refresh reuse it
  useEffect(() => { loadMyRegs(); }, [loadMyRegs]);
  useEffect(() => {
    const ch = supabase.channel('t_counts')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tournament_participants' }, load).subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [load]);

  // ── Hero rotation ─────────────────────────────────────────────────────────
  const heroTournaments = useMemo(() =>
    tournaments
      .filter(isPublicTournament)
      .filter(isCurrentTournament)
      .sort((a, b) => (a.status === 'ongoing' ? -1 : 1) - (b.status === 'ongoing' ? -1 : 1))
      .slice(0, 5),
    [tournaments]);
  useEffect(() => {
    if (heroTournaments.length <= 1) return;
    const id = setInterval(() => setHeroIdx(i => (i + 1) % heroTournaments.length), 7000);
    return () => clearInterval(id);
  }, [heroTournaments.length]);

  // ── Registration ──────────────────────────────────────────────────────────
  const handleRegister = useCallback(async (t: Tournament) => {
    if (!isAuthenticated || !user) { toast.error('Sign in to register.'); return; }
    if (t.current_players >= t.max_players) { toast.error('Tournament is full.'); return; }
    if (isExpired(t)) { toast.error('This tournament has ended.'); return; }
    if (myRegs.has(t.id)) { toast.info('Already registered!'); return; }
    // Paid tournaments are confirmed on the detail page (fee disclosure + in-game name).
    if (Number(t.entry_fee) > 0) {
      toast.info('This tournament has an entry fee — review the details and confirm on its page.');
      navigate(`/tournaments/${t.id}`);
      return;
    }
    setRegistering(true);
    // Joining is a single server-side transaction (capacity, window, fee, rejoin).
    const { error } = await supabaseUntyped.rpc('join_tournament', { p_tournament_id: t.id, p_in_game_username: null });
    if (error) {
      toast.error(error.message === 'Already registered' ? 'Already registered!' : 'Registration failed: ' + error.message);
    } else {
      setMyRegs(prev => new Set([...prev, t.id]));
      load();
      const isFirst = myRegs.size === 0;
      await awardXpAndNotify(user.id, isFirst ? 'first_tournament' : 'tournament_joined', { tournament: t.name });
    }
    setRegistering(false);
  }, [isAuthenticated, user, myRegs, load, navigate]);

  const handleWithdraw = useCallback(async (t: Tournament) => {
    if (!user) { toast.error('Sign in to withdraw.'); return; }
    if (t.status !== 'upcoming') {
      toast.error(t.status === 'ongoing' ? 'Tournament has already started.' : 'Tournament is completed.');
      return;
    }
    const { error } = await supabaseUntyped.rpc('withdraw_from_tournament', {
      p_tournament_id: t.id,
    });
    if (error) {
      const msg: string = error.message ?? '';
      if (msg.includes('already started'))      toast.error('Tournament has already started.');
      else if (msg.includes('not registered') || msg.includes('not found'))
                                                 toast.error('Registration not found.');
      else if (msg.includes('completed'))        toast.error('Tournament is already completed.');
      else if (msg.includes('already withdrawn'))toast.error('Already withdrawn from this tournament.');
      else                                       toast.error(msg || 'Withdrawal failed. Please try again.');
      return;
    }
    toast.success('Successfully withdrawn from tournament.');
    setMyRegs(prev => { const s = new Set(prev); s.delete(t.id); return s; });
    load();
  }, [user, load]);

  const handleShare = useCallback(async (t: Tournament, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const url = `${window.location.origin}/tournaments/${t.id}`;
    if (navigator.share) {
      try { await navigator.share({ title: t.name, text: `Join ${t.name} — Prize: ${t.prize_pool}`, url }); }
      catch { /* cancelled */ }
    } else {
      await navigator.clipboard.writeText(url);
      toast.success('Link copied!');
    }
  }, []);

  // ── Derived ───────────────────────────────────────────────────────────────
  const visibleTournaments = useMemo(() => tournaments.filter(isPublicTournament), [tournaments]);

  const counts = useMemo(() => ({
    all:       visibleTournaments.length,
    upcoming:  visibleTournaments.filter(t => t.status === 'upcoming').length,
    ongoing:   visibleTournaments.filter(t => t.status === 'ongoing').length,
    completed: visibleTournaments.filter(t => t.status === 'completed').length,
  }), [visibleTournaments]);

  const totalPlayers = useMemo(() => visibleTournaments.reduce((s, t) => s + t.current_players, 0), [visibleTournaments]);

  const totalPrize = useMemo(() => {
    const n = visibleTournaments.reduce((s, t) => s + prizeNumber(t.prize_pool), 0);
    const cur = visibleTournaments.find(t => t.prize_pool)?.prize_pool?.replace(/[0-9,.\s]/g, '').trim() || 'PP';
    if (n <= 0) return '—';
    return cur === 'PP' ? `${n.toLocaleString()} PP` : `${cur}${n.toLocaleString()}`;
  }, [visibleTournaments]);

  const filtered = useMemo(() =>
    visibleTournaments.filter(t =>
      (activeFilter === 'all' || t.status === activeFilter) &&
      (selectedGameId === 'all' || t.game_id === selectedGameId) &&
      (!search || t.name.toLowerCase().includes(search.toLowerCase()) || t.games?.name.toLowerCase().includes(search.toLowerCase()))
    ), [visibleTournaments, activeFilter, selectedGameId, search]);

  const heroT = heroTournaments[heroIdx] ?? null;

  const FILTER_TABS = [
    { value: 'all' as const,       label: 'All',       icon: Hash },
    { value: 'upcoming' as const,  label: 'Upcoming',  icon: Calendar },
    { value: 'ongoing' as const,   label: 'Live',      icon: Flame },
    { value: 'completed' as const, label: 'Completed', icon: CheckCircle },
  ];

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen pb-24">
      <TournamentsSEO />
      <div className="max-w-7xl mx-auto px-4 sm:px-8 lg:px-12 pt-20 relative z-20 space-y-3 empty:hidden">
        <PlayerNextStepCard />
        <LiveNowStrip />
      </div>

      {/* ═══════════════════════ HERO SECTION ════════════════════════════════ */}
      <section className={`relative flex items-end overflow-hidden ${heroT ? 'lg:min-h-[55vh]' : ''}`}>
        {/* Background */}
        <AnimatePresence mode="sync">
          {heroT ? (
            <motion.div key={heroT.id} initial={{ opacity: 0, scale: 1.04 }} animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }} transition={{ duration: 0.9 }} className="absolute inset-0">
              {resolveGameImage(heroT.games?.name ?? '', heroT.games?.image_url) ? (
                <img src={resolveGameImage(heroT.games?.name ?? '', heroT.games?.image_url)!} alt=""
                  className="w-full h-full object-cover" />
              ) : (
                <div className={`w-full h-full bg-gradient-to-br ${gameGradient(heroT.games?.name)}`} />
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-[#0e0e10] via-[#0e0e10]/55 to-[#0e0e10]/10" />
              <div className="absolute inset-0 bg-gradient-to-r from-[#0e0e10]/85 via-transparent to-transparent" />
            </motion.div>
          ) : (
            <div className="absolute inset-0 bg-background" />
          )}
        </AnimatePresence>


        {/* Hero content */}
        <div className="relative z-10 w-full pt-10 sm:pt-14 pb-6 px-4 sm:px-8 lg:px-12 max-w-7xl mx-auto">
          <AnimatePresence mode="wait">
            {heroT ? (
              <motion.div key={heroT.id} initial={{ opacity: 0, y: 28 }} animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -16 }} transition={{ duration: 0.5 }}>
                <div className="flex items-center gap-3 mb-4 flex-wrap">
                  <StatusPill status={heroT.status} />
                  <span className="text-white/50 text-sm">{heroT.games?.icon} {heroT.games?.name}</span>
                  {Boolean(heroT.entry_fee) && String(heroT.entry_fee) !== 'Free' && Number(heroT.entry_fee) !== 0 && (
                    <span className="px-2.5 py-1 rounded-full bg-green-500/15 border border-green-500/25 text-green-400 text-xs">{heroT.entry_fee} entry</span>
                  )}
                </div>

                <h1 className="font-orbitron font-black text-3xl sm:text-4xl md:text-5xl lg:text-6xl text-white leading-tight mb-5 max-w-3xl">
                  {heroT.name}
                </h1>

                <div className="flex items-center flex-wrap gap-4 mb-6 text-sm">
                  <div className="flex items-center gap-2 text-yellow-400">
                    <Trophy className="w-4 h-4" />
                    <span className="font-bold">
                      {/^\d+(\.\d+)?$/.test(String(heroT.prize_pool ?? '').trim())
                        ? `${Number(heroT.prize_pool).toLocaleString()} PP`
                        : (heroT.prize_pool || '0 PP')}
                    </span>
                    <span className="text-white/60">prize pool</span>
                  </div>
                  <div className="w-px h-4 bg-white/20 hidden sm:block" />
                  <div className="flex items-center gap-2 text-cyan-400">
                    <Users className="w-4 h-4" />
                    <span className="font-bold">{heroT.current_players}/{heroT.max_players}</span>
                    <span className="text-white/60">players</span>
                  </div>
                  <div className="w-px h-4 bg-white/20 hidden sm:block" />
                  <div className="flex items-center gap-2 text-purple-300">
                    <Calendar className="w-4 h-4" />
                    <span>{format(new Date(heroT.date), 'MMM d, yyyy')}</span>
                  </div>
                  {heroT.duration && (
                    <>
                      <div className="w-px h-4 bg-white/20 hidden sm:block" />
                      <div className="flex items-center gap-2 text-white/50">
                        <Clock className="w-4 h-4" />
                        <span>{heroT.duration}</span>
                      </div>
                    </>
                  )}
                </div>

                {heroT.status === 'upcoming' && !isPast(new Date(heroT.date)) && (
                  <div className="mb-7 inline-flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-black/40 border border-border backdrop-blur-sm">
                    <Clock className="w-4 h-4 text-white/60" />
                    <span className="text-xs text-white/60 uppercase tracking-wider">Starts In</span>
                    <Countdown to={heroT.date} />
                  </div>
                )}

                <div className="flex flex-wrap gap-3">
                  {heroT.status === 'upcoming' && !myRegs.has(heroT.id) && (
                    <Button onClick={() => handleRegister(heroT)} disabled={registering || heroT.current_players >= heroT.max_players}
                      className="h-12 px-8 bg-primary  text-white font-bold gap-2 rounded-2xl hover:shadow-cyan-500/40 transition-all">
                      {registering ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}Register Now
                    </Button>
                  )}
                  {heroT.status === 'upcoming' && myRegs.has(heroT.id) && (
                    <Button className="h-12 px-8 bg-green-500/20 border border-green-500/30 text-green-400 font-bold gap-2 rounded-2xl hover:bg-green-500/30">
                      <UserCheck className="w-4 h-4" />You're Registered
                    </Button>
                  )}
                  {heroT.status === 'ongoing' && (
                    <Button onClick={() => navigate(`/tournaments/${heroT.id}`)}
                      className="h-12 px-8 bg-red-500/20 border border-red-500/30 text-red-400 hover:bg-red-500/30 font-bold gap-2 rounded-2xl">
                      <Flame className="w-4 h-4 animate-pulse" />Watch Live
                    </Button>
                  )}
                  <Button variant="outline" onClick={() => navigate(`/tournaments/${heroT.id}`)}
                    className="h-12 px-6 border-border text-white hover:bg-white/[0.08] rounded-2xl gap-2 font-bold">
                    <Info className="w-4 h-4" />Tournament Details
                  </Button>
                  <button type="button" onClick={() => handleShare(heroT)} aria-label="Share tournament"
                    className="h-12 w-12 flex items-center justify-center rounded-2xl border border-border text-white/60 hover:text-white hover:bg-white/[0.08] transition-all">
                    <Share2 className="w-4 h-4" />
                  </button>
                </div>
              </motion.div>
            ) : !loading ? (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                <h1 className="font-orbitron font-black text-4xl sm:text-5xl md:text-6xl text-white mb-4">
                  Tournament Arena
                </h1>
                <p className="text-white/50 text-lg max-w-xl mb-6">Africa's premier esports tournament platform.</p>
                {isAuthenticated && (
                  <Button asChild className="h-12 px-8 bg-primary text-white font-bold gap-2 rounded-2xl">
                    <Link to="/tournaments/create"><Zap className="w-4 h-4" />Create Tournament</Link>
                  </Button>
                )}
              </motion.div>
            ) : null}
          </AnimatePresence>

          {/* Carousel dots */}
          {heroTournaments.length > 1 && (
            <div className="flex items-center gap-1 mt-6">
              {heroTournaments.map((_, i) => (
                <button key={i} type="button" onClick={() => setHeroIdx(i)}
                  aria-label={`Show featured tournament ${i + 1}`}
                  className="py-3 px-1 flex items-center justify-center">
                  <span className={`block h-1.5 rounded-full transition-all duration-300 ${i === heroIdx ? 'w-8 bg-cyan-400' : 'w-2 bg-white/20 hover:bg-white/40'}`} />
                </button>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* ═══════════════════════ STATS BAR ═══════════════════════════════════ */}
      <motion.section initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }}
        className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 mt-8 mb-14">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { icon: Trophy,     label: 'Tournaments',   val: counts.all,     suffix: '' },
            { icon: Flame,      label: 'Live now',      val: counts.ongoing, suffix: '' },
            { icon: Users,      label: 'Total players', val: totalPlayers,   suffix: '+' },
            { icon: DollarSign, label: 'Prize pools',   val: 0, rawVal: totalPrize },
          ].map(({ icon: Icon, label, val, suffix, rawVal }) => (
            <div key={label} className="gaming-card p-5">
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Icon className="w-4 h-4" />{label}
              </div>
              <div className="mt-2 text-3xl font-semibold tracking-tight tabular-nums">
                {rawVal ? rawVal : loading ? '—' : <AnimatedNumber value={val} suffix={suffix} />}
              </div>
            </div>
          ))}
        </div>
      </motion.section>

      {/* ═══════════════════════ TOURNAMENT DISCOVERY ════════════════════════ */}
      <motion.section className="max-w-7xl mx-auto px-4 sm:px-6 mb-20 content-section">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
          <div>
            <h2 className="font-orbitron font-bold text-2xl sm:text-3xl">All Tournaments</h2>
            <p className="text-muted-foreground text-sm mt-1">Find your next challenge</p>
          </div>
          <Button asChild className="bg-primary text-white gap-2 font-bold min-h-[44px]">
            <Link to="/tournaments/create"><Zap className="w-4 h-4" />Create Tournament</Link>
          </Button>
        </div>

        {/* 1-Click Game Quick-Filter Rail (Challengermode pattern) */}
        {railGames.length > 0 && (
          <GameQuickRail
            games={railGames}
            selectedGameId={selectedGameId}
            onSelect={setSelectedGameId}
            className="mb-5"
          />
        )}

        {/* Filters + search */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 mb-6">
          <div className="flex gap-2 flex-wrap">
            {FILTER_TABS.map(({ value, label, icon: Icon }) => (
              <button key={value} onClick={() => setActiveFilter(value)}
                className={`flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-medium border transition-all ${
                  activeFilter === value
                    ? 'bg-primary text-white border-0'
                    : 'bg-white/5 border-border text-white/50 hover:text-white hover:bg-white/[0.08]'
                }`}>
                <Icon className="w-3.5 h-3.5" />{label}
                <span className="ml-1 text-xs">({counts[value]})</span>
              </button>
            ))}
          </div>
          <div className="relative sm:ml-auto w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input placeholder="Search…" value={search} onChange={e => setSearch(e.target.value)}
              className="pl-10 bg-white/5 border-border focus:border-cyan-500/40 h-9 text-sm" />
            {search && (
              <button onClick={() => setSearch('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-white">
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {fetchError ? (
          <div className="text-center py-20">
            <X className="w-10 h-10 mx-auto text-red-400 mb-3" />
            <p className="text-red-400 text-sm mb-4">{userMessage(fetchError)}</p>
            <Button onClick={load} variant="outline" size="sm">Retry</Button>
          </div>
        ) : (
          <AnimatePresence mode="popLayout">
            {loading ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {[1,2,3,4,5,6].map(i => <TSkel key={i} />)}
              </div>
            ) : filtered.length === 0 ? (
              <motion.div key="empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-center py-24">
                <Trophy className="w-16 h-16 mx-auto text-white/50 mb-4" />
                <h3 className="font-orbitron text-xl text-white/60 mb-2">No tournaments found</h3>
                <p className="text-muted-foreground text-sm mb-6">{search ? `No results for "${search}"` : 'Try a different filter'}</p>
                <Button onClick={() => { setActiveFilter('all'); setSelectedGameId('all'); setSearch(''); }} variant="outline" size="sm">Clear Filters</Button>
              </motion.div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {filtered.map(t => (
                  <TournamentCard key={t.id} t={t} isReg={myRegs.has(t.id)}
                    onOpen={() => navigate(`/tournaments/${t.id}`)} onRegister={() => handleRegister(t)}
                    onWithdraw={() => handleWithdraw(t)} onShare={() => handleShare(t)}
                    registering={registering} />
                ))}
              </div>
            )}
          </AnimatePresence>
        )}
      </motion.section>

      {/* ═══════════════════════ HALL OF FAME ════════════════════════════════ */}
      <HallOfFame completed={visibleTournaments.filter(t => t.status === 'completed')} />

      {/* ═══════════════════════ CTA BANNER ══════════════════════════════════ */}
      <motion.section initial={{ opacity: 0, y: 20 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }}
        className="max-w-7xl mx-auto px-4 sm:px-6 mt-20 mb-8 content-section">
        <div className="relative gaming-card p-8 sm:p-12 text-center overflow-hidden">
          <div className="relative z-10">
            <div className="w-16 h-16 rounded-2xl bg-primary flex items-center justify-center mx-auto mb-5">
              <Swords className="w-8 h-8 text-white" />
            </div>
            <h2 className="font-orbitron font-black text-2xl sm:text-3xl md:text-4xl text-white mb-3">
              Ready to Compete?
            </h2>
            <p className="text-muted-foreground text-lg max-w-xl mx-auto mb-8">
              Join Africa's most competitive esports platform. Prove your skills, climb the ranks, and claim your prize.
            </p>
            <div className="flex items-center justify-center gap-4 flex-wrap">
              {isAuthenticated ? (
                <Button asChild className="h-12 px-8 bg-primary text-white font-bold gap-2 rounded-2xl">
                  <Link to="/tournaments/create"><Zap className="w-4 h-4" />Create a Tournament</Link>
                </Button>
              ) : (
                <Button asChild className="h-12 px-8 bg-primary text-white font-bold gap-2 rounded-2xl">
                  <Link to="/register"><Zap className="w-4 h-4" />Join PulsePlay Free</Link>
                </Button>
              )}
              <Button asChild variant="outline" className="h-12 px-6 border-border text-white hover:bg-white/[0.08] rounded-2xl gap-2">
                <Link to="/community"><Globe className="w-4 h-4" />Join Community</Link>
              </Button>
            </div>
          </div>
        </div>
      </motion.section>
    </div>
  );
}
