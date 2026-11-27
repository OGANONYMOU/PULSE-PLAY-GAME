import React, { useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import { Gamepad2, Trophy, Users, ArrowLeft, Share2, ChevronRight, Star, MessageSquare, Play, Crown, Swords, Bell, BellOff, Plus, BarChart3, Loader2, Zap } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { GameDetailSEO } from '@/components/SEO';
import { resolveGameImage } from '@/lib/gameImages';
import { ClanCard, ClipMini, DiscussRow, EmptyState, GameHubSkeleton, HubTournamentCard, LbRow, NewsCard, StatPill } from './game-detail/HubCards';
import { BADGE_COLORS, CATEGORY_META, isHubTab, type Clip, type Club, type Game, type GameNews, type HubTab, type LeaderboardEntry, type Post, type Tournament, type TournamentFilter } from './game-detail/types';

// ═══════════════════════════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════════════════════════

export function GameDetail(): React.ReactElement {
  const { id: gameId } = useParams<{ id: string }>();
  const { user, isAuthenticated } = useAuth();
  const [searchParams] = useSearchParams();

  // Core data
  const [game, setGame]           = useState<Game | null>(null);
  const [loading, setLoading]     = useState(true);
  const [error, setError]         = useState<string | null>(null);
  const tabParam = searchParams.get('tab');
  const [activeTab, setActiveTab] = useState<HubTab>(isHubTab(tabParam) ? tabParam : 'overview');

  // Per-tab data
  const [tournaments, setTournaments] = useState<Tournament[]>([]);
  const [clips, setClips]             = useState<Clip[]>([]);
  const [clubs, setClubs]             = useState<Club[]>([]);
  const [posts, setPosts]             = useState<Post[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [news, setNews]               = useState<GameNews[]>([]);

  // UI state
  const [isFollowing, setIsFollowing]       = useState(false);
  const [followLoading, setFollowLoading]   = useState(false);
  const [tournamentFilter, setTournamentFilter] = useState<TournamentFilter>('all');
  const [lbLoading, setLbLoading]           = useState(false);
  const didLoadSecondary = useRef(false);

  // ── Primary data load ───────────────────────────────────────────────────────
  const loadPrimary = useCallback(async () => {
    if (!gameId) return;
    setLoading(true);
    setError(null);

    const [gRes, tRes, clipRes, clubRes, postRes] = await Promise.all([
      (supabase as any).from('games').select('*').eq('id', gameId).single(),

      supabase.from('tournaments')
        .select('id, name, status, date, prize_pool, max_players, current_players, entry_fee, tournament_family, tournament_type')
        .eq('game_id', gameId)
        .order('date', { ascending: true })
        .limit(24),

      (supabase as any).from('clips')
        .select('id, title, object_key, thumbnail_key, likes_count, views_count, created_at, profiles(username, avatar_url)')
        .eq('game_id', gameId)
        .order('likes_count', { ascending: false })
        .limit(12),

      (supabase as any).from('clubs')
        .select('id, name, tag, description, logo_url, member_count, wins, points, is_public, game_id, games(name, icon)')
        .eq('game_id', gameId)
        .order('member_count', { ascending: false })
        .limit(12),

      (supabase as any).from('posts')
        .select('id, title, content, tag, likes, comments, created_at, author:profiles(username, avatar_url)')
        .order('created_at', { ascending: false })
        .limit(15),
    ]);

    if (gRes.error || !gRes.data) {
      setError('Game not found');
      setLoading(false);
      return;
    }

    setGame(gRes.data as unknown as Game);
    setTournaments((tRes.data ?? []) as unknown as Tournament[]);
    setClips((clipRes.data ?? []) as unknown as Clip[]);
    setClubs((clubRes.data ?? []) as unknown as Club[]);

    // Normalise author: PostgREST can return array or object
    const rawPosts = (postRes.data ?? []) as unknown as Array<Post & { author: Post['author'] | Post['author'][] }>;
    setPosts(rawPosts.map(p => ({
      ...p,
      author: Array.isArray(p.author) ? p.author[0] : p.author,
    })));

    setLoading(false);
  }, [gameId]);

  // ── Secondary data load (follow status, leaderboard, news) ─────────────────
  const loadSecondary = useCallback(async () => {
    if (!gameId || didLoadSecondary.current) return;
    didLoadSecondary.current = true;

    // Follow status
    if (user) {
      const { data: fData } = await (supabase as any)
        .from('game_follows')
        .select('id')
        .eq('game_id', gameId)
        .eq('user_id', user.id)
        .maybeSingle();
      setIsFollowing(!!fData);
    }

    // Leaderboard: 2-step query to avoid complex join
    setLbLoading(true);
    try {
      const { data: tIds } = await supabase
        .from('tournaments')
        .select('id')
        .eq('game_id', gameId);

      if (tIds && tIds.length > 0) {
        const ids = tIds.map((t: { id: string }) => t.id);
        const { data: participants } = await (supabase as any)
          .from('tournament_participants')
          .select('user_id, final_placement, profiles(username, avatar_url)')
          .in('tournament_id', ids)
          .limit(200);

        if (participants && participants.length > 0) {
          type RawParticipant = {
            user_id: string;
            final_placement: number | null;
            profiles: { username: string; avatar_url: string | null; gamercred_score: number | null; pulse_points: number | null } | null;
          };

          const map = new Map<string, LeaderboardEntry>();

          (participants as unknown as RawParticipant[]).forEach(p => {
            const prof = p.profiles;
            if (!prof) return;
            const existing = map.get(p.user_id);
            if (!existing) {
              map.set(p.user_id, {
                user_id: p.user_id,
                username: prof.username,
                avatar_url: prof.avatar_url,
                gamercred: prof.gamercred_score ?? 0,
                pulse_points: prof.pulse_points ?? 0,
                tournament_wins: p.final_placement === 1 ? 1 : 0,
                tournaments_played: 1,
                rank: 0,
              });
            } else {
              existing.tournaments_played++;
              if (p.final_placement === 1) existing.tournament_wins++;
            }
          });

          const sorted = Array.from(map.values())
            .sort((a, b) => b.gamercred - a.gamercred || b.tournament_wins - a.tournament_wins)
            .slice(0, 25)
            .map((e, i) => ({ ...e, rank: i + 1 }));

          setLeaderboard(sorted);
        }
      }
    } catch (err) {
      console.error('[GameHub] leaderboard load error:', err);
    } finally {
      setLbLoading(false);
    }

    // Game news
    const { data: newsData } = await (supabase as any)
      .from('game_news')
      .select('*, profiles(username, avatar_url)')
      .eq('game_id', gameId)
      .order('is_pinned', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(8);

    if (newsData) setNews(newsData as unknown as GameNews[]);
  }, [gameId, user]);

  useEffect(() => {
    loadPrimary();
    return () => { didLoadSecondary.current = false; };
  }, [loadPrimary]);

  useEffect(() => {
    if (!loading && game) loadSecondary();
  }, [loading, game, loadSecondary]);

  // ── Follow / Unfollow ───────────────────────────────────────────────────────
  const handleFollow = async () => {
    if (!isAuthenticated || !user) { toast.error('Sign in to follow games'); return; }
    setFollowLoading(true);
    try {
      if (isFollowing) {
        await (supabase as any).from('game_follows').delete().eq('game_id', gameId!).eq('user_id', user.id);
        setIsFollowing(false);
        setGame(prev => prev ? { ...prev, follower_count: Math.max(0, (prev.follower_count || 0) - 1) } : prev);
      } else {
        await (supabase as any).from('game_follows').insert({ game_id: gameId!, user_id: user.id });
        setIsFollowing(true);
        setGame(prev => prev ? { ...prev, follower_count: (prev.follower_count || 0) + 1 } : prev);
        toast.success(`Following ${game?.name}! 🎮`);
      }
    } catch {
      toast.error('Failed to update follow status');
    } finally {
      setFollowLoading(false);
    }
  };

  // ── Share ───────────────────────────────────────────────────────────────────
  const handleShare = async () => {
    const url = `${window.location.origin}/games/${gameId}`;
    if (navigator.share) {
      try { await navigator.share({ title: `${game?.name} on PulsePlay`, url }); } catch { /* cancelled */ }
    } else {
      await navigator.clipboard.writeText(url);
      toast.success('Link copied!');
    }
  };

  // ── Derived ─────────────────────────────────────────────────────────────────
  if (loading) return <GameHubSkeleton />;

  if (error || !game) {
    return (
      <div className="min-h-screen pt-20 sm:pt-24 px-4 pb-16 flex items-center justify-center">
        <div className="text-center">
          <Gamepad2 className="w-16 h-16 mx-auto text-white/50 mb-4" />
          <h1 className="font-orbitron text-2xl font-bold mb-2 text-white">{error ?? 'Game not found'}</h1>
          <Button asChild variant="outline" className="border-border">
            <Link to="/games"><ArrowLeft className="w-4 h-4 mr-2" />Back to Games</Link>
          </Button>
        </div>
      </div>
    );
  }

  const cat     = CATEGORY_META[game.category] ?? CATEGORY_META.other;
  const badgeCls = game.badge ? (BADGE_COLORS[game.badge] ?? 'bg-purple-500') : '';
  const gameImg  = resolveGameImage(game.name, game.logo_url ?? game.image_url);
  const liveTournaments     = tournaments.filter(t => t.status === 'ongoing');
  const upcomingTournaments = tournaments.filter(t => t.status === 'upcoming');
  const fmt = (n: number) => n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(n);

  const filteredTournaments = tournamentFilter === 'all'
    ? tournaments
    : tournaments.filter(t => t.status === tournamentFilter);

  const HUB_TABS: { id: HubTab; label: string; icon: React.ReactNode; count?: number }[] = [
    { id: 'overview',     label: 'Overview',     icon: <Star className="w-3.5 h-3.5" /> },
    { id: 'tournaments',  label: 'Tournaments',  icon: <Trophy className="w-3.5 h-3.5" />, count: tournaments.length },
    { id: 'clips',        label: 'Clips',        icon: <Play className="w-3.5 h-3.5" />,  count: clips.length },
    { id: 'leaderboard',  label: 'Leaderboard',  icon: <BarChart3 className="w-3.5 h-3.5" /> },
    { id: 'clans',        label: 'Clans',        icon: <Swords className="w-3.5 h-3.5" />, count: clubs.length },
    { id: 'discuss',      label: 'Discuss',      icon: <MessageSquare className="w-3.5 h-3.5" />, count: posts.length },
  ];

  return (
    <div className="min-h-screen pb-24">
      <GameDetailSEO name={game.name} />

      {/* ═══ CINEMATIC HERO ═══════════════════════════════════════════════════ */}
      <div className="relative pt-16 sm:pt-20 overflow-hidden">

        {/* Background layers */}
        <div
          className="absolute inset-0 z-0"
          style={{
            background: `
              radial-gradient(ellipse 90% 70% at 50% -10%,
                ${cat.accent}22 0%,
                ${cat.accent}08 40%,
                transparent 70%
              )
            `,
          }}
        />
        {gameImg && (
          <div className="absolute inset-0 z-0 overflow-hidden pointer-events-none">
            <img
              src={gameImg}
              alt=""
              aria-hidden
              className="w-full h-full object-cover opacity-[0.04] scale-110 blur-2xl"
            />
          </div>
        )}

        <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 pt-6 pb-0">
          {/* Breadcrumb */}
          <Link
            to="/games"
            className="inline-flex items-center gap-1.5 text-xs text-white/60 hover:text-white/70 mb-5 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />Games
          </Link>

          {/* Hero row */}
          <div className="flex flex-col sm:flex-row sm:items-start gap-5 mb-6">

            {/* Game icon / cover */}
            <div className="flex-shrink-0">
              <div
                className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl overflow-hidden border border-border bg-white/5 flex items-center justify-center shadow-xl"
                style={{ boxShadow: `0 0 30px ${cat.accent}30` }}
              >
                {gameImg ? (
                  <img
                    src={gameImg}
                    alt={game.name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <span className="text-5xl leading-none">{game.icon}</span>
                )}
              </div>
            </div>

            {/* Info */}
            <div className="flex-1 min-w-0">
              {/* Badges */}
              <div className="flex items-center gap-2 mb-2 flex-wrap">
                <span
                  className="text-[11px] px-2.5 py-1 rounded-full border font-semibold flex items-center gap-1"
                  style={{
                    borderColor: `${cat.accent}40`,
                    background: `${cat.accent}18`,
                    color: cat.accent,
                  }}
                >
                  {cat.icon}{cat.label}
                </span>
                {game.badge && (
                  <span className={cn('text-[11px] px-2.5 py-1 rounded-full text-white font-bold', badgeCls)}>
                    {game.badge}
                  </span>
                )}
                {liveTournaments.length > 0 && (
                  <span className="text-[11px] px-2.5 py-1 rounded-full bg-green-500/15 text-green-400 border border-green-500/30 font-bold flex items-center gap-1 animate-pulse">
                    <span className="w-1.5 h-1.5 rounded-full bg-green-400" />
                    {liveTournaments.length} LIVE
                  </span>
                )}
              </div>

              {/* Name */}
              <h1 className="font-orbitron text-2xl sm:text-3xl font-black text-white mb-2 leading-tight">
                {game.name}
              </h1>
              <p className="text-white/60 text-sm leading-relaxed mb-4 max-w-2xl line-clamp-2">
                {game.description}
              </p>

              {/* Stats pills */}
              <div className="flex flex-wrap gap-2 mb-4">
                <StatPill icon={<Users className="w-3 h-3" />}    value={game.player_count || 0}       label="players" />
                <StatPill icon={<Trophy className="w-3 h-3" />}   value={tournaments.length}             label="tournaments" />
                <StatPill icon={<Swords className="w-3 h-3" />}   value={clubs.length}                   label="clans" />
                <StatPill icon={<Bell className="w-3 h-3" />}     value={fmt(game.follower_count || 0)}  label="following" />
              </div>

              {/* Actions */}
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  onClick={handleFollow}
                  disabled={followLoading}
                  className={cn(
                    'gap-1.5 font-semibold h-8 px-3 text-xs transition-all',
                    isFollowing
                      ? 'bg-white/[0.08] hover:bg-white/[0.14] text-white border border-border'
                      : 'bg-primary text-white hover:opacity-90',
                  )}
                >
                  {followLoading
                    ? <Loader2 className="w-3 h-3 animate-spin" />
                    : isFollowing
                      ? <><BellOff className="w-3 h-3" />Following</>
                      : <><Bell className="w-3 h-3" />Follow</>
                  }
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleShare}
                  className="border-border hover:border-foreground/30 gap-1.5 h-8 px-3 text-xs text-white/60 hover:text-white"
                >
                  <Share2 className="w-3 h-3" />Share
                </Button>
                {upcomingTournaments.length > 0 && (
                  <Button
                    size="sm"
                    asChild
                    className="bg-white/[0.06] hover:bg-white/[0.12] text-white border border-border gap-1.5 h-8 px-3 text-xs"
                  >
                    <Link to={`/tournaments?game=${gameId}`}>
                      <Zap className="w-3 h-3 text-yellow-400" />
                      {upcomingTournaments.length} Open {upcomingTournaments.length === 1 ? 'Tournament' : 'Tournaments'}
                    </Link>
                  </Button>
                )}
              </div>
            </div>
          </div>

          {/* ═══ TAB BAR ═══════════════════════════════════════════════════════ */}
          <div
            className="flex items-center gap-0 overflow-x-auto scrollbar-none border-b border-border"
            role="tablist"
          >
            {HUB_TABS.map(tab => (
              <button
                key={tab.id}
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  'flex items-center gap-1.5 px-4 py-3 text-[11px] font-bold whitespace-nowrap',
                  'transition-all border-b-2 -mb-px outline-none',
                  activeTab === tab.id
                    ? 'border-cyan-400 text-cyan-400'
                    : 'border-transparent text-white/50 hover:text-white/65 hover:border-foreground/30',
                )}
              >
                {tab.icon}
                {tab.label}
                {typeof tab.count === 'number' && tab.count > 0 && (
                  <span className={cn(
                    'text-[11px] px-1.5 py-0.5 rounded-full font-black ml-0.5',
                    activeTab === tab.id ? 'bg-cyan-500/20 text-cyan-400' : 'bg-white/[0.08] text-white/60',
                  )}>
                    {tab.count}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* ═══ TAB CONTENT ══════════════════════════════════════════════════════ */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-6">
        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.15 }}
          >

            {/* ── OVERVIEW ─────────────────────────────────────────────────── */}
            {activeTab === 'overview' && (
              <div className="space-y-7">

                {/* Quick-stat grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {[
                    { label: 'Live Now',   val: liveTournaments.length > 0 ? `${liveTournaments.length} Live` : '—', color: 'text-green-400',  from: 'from-foreground/[0.04]' },
                    { label: 'Upcoming',   val: upcomingTournaments.length || '—',                                   color: 'text-foreground', from: 'from-foreground/[0.04]' },
                    { label: 'Clans',      val: clubs.length || '—',                                                  color: 'text-foreground', from: 'from-foreground/[0.04]' },
                    { label: 'Community',  val: fmt(game.player_count || 0),                                          color: 'text-foreground', from: 'from-foreground/[0.04]' },
                  ].map(s => (
                    <div key={s.label} className={cn('rounded-2xl bg-gradient-to-br to-transparent border border-border p-4', s.from)}>
                      <div className={cn('font-orbitron text-2xl font-black mb-0.5', s.color)}>{s.val}</div>
                      <div className="text-[11px] text-white/60 uppercase tracking-wider">{s.label}</div>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

                  {/* Active/Upcoming Tournaments */}
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <h2 className="font-orbitron font-bold text-sm text-white">Tournaments</h2>
                      <button
                        onClick={() => setActiveTab('tournaments')}
                        className="text-xs text-cyan-400 hover:text-cyan-300 flex items-center gap-0.5 transition-colors"
                      >
                        See all <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {tournaments.slice(0, 3).length > 0 ? (
                      <div className="space-y-3">
                        {tournaments.slice(0, 3).map(t => (
                          <HubTournamentCard key={t.id} t={t} game={game} />
                        ))}
                      </div>
                    ) : (
                      <div className="rounded-2xl bg-white/[0.02] border border-border p-8 text-center">
                        <Trophy className="w-8 h-8 mx-auto text-white/50 mb-2" />
                        <p className="text-xs text-white/60">No tournaments yet</p>
                      </div>
                    )}
                  </div>

                  {/* Right column: clips + news or leaderboard preview */}
                  <div className="space-y-5">
                    {clips.length > 0 && (
                      <div>
                        <div className="flex items-center justify-between mb-3">
                          <h2 className="font-orbitron font-bold text-sm text-white">Top Clips</h2>
                          <button onClick={() => setActiveTab('clips')} className="text-xs text-cyan-400 hover:text-cyan-300 flex items-center gap-0.5 transition-colors">
                            See all <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          {clips.slice(0, 4).map(c => <ClipMini key={c.id} clip={c} />)}
                        </div>
                      </div>
                    )}

                    {news.length > 0 && (
                      <div>
                        <h2 className="font-orbitron font-bold text-sm text-white mb-3">Latest News</h2>
                        <div className="space-y-2">
                          {news.slice(0, 3).map(n => <NewsCard key={n.id} news={n} />)}
                        </div>
                      </div>
                    )}

                    {clips.length === 0 && news.length === 0 && leaderboard.length > 0 && (
                      <div>
                        <div className="flex items-center justify-between mb-3">
                          <h2 className="font-orbitron font-bold text-sm text-white">Top Players</h2>
                          <button onClick={() => setActiveTab('leaderboard')} className="text-xs text-cyan-400 hover:text-cyan-300 flex items-center gap-0.5 transition-colors">
                            Full board <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="space-y-2">
                          {leaderboard.slice(0, 5).map(e => <LbRow key={e.user_id} entry={e} />)}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Clans preview */}
                {clubs.length > 0 && (
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <h2 className="font-orbitron font-bold text-sm text-white">Active Clans</h2>
                      <button onClick={() => setActiveTab('clans')} className="text-xs text-cyan-400 hover:text-cyan-300 flex items-center gap-0.5 transition-colors">
                        See all <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {clubs.slice(0, 3).map(c => <ClanCard key={c.id} club={c} />)}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ── TOURNAMENTS ──────────────────────────────────────────────── */}
            {activeTab === 'tournaments' && (
              <div>
                {/* Filter bar */}
                <div className="flex items-center gap-2 mb-5 flex-wrap">
                  {(['all', 'upcoming', 'ongoing', 'completed'] as TournamentFilter[]).map(f => {
                    const count = f === 'all' ? tournaments.length
                      : f === 'ongoing' ? liveTournaments.length
                      : f === 'upcoming' ? upcomingTournaments.length
                      : tournaments.filter(t => t.status === 'completed').length;
                    return (
                      <button
                        key={f}
                        onClick={() => setTournamentFilter(f)}
                        className={cn(
                          'text-xs px-3 py-1.5 rounded-full font-semibold capitalize border transition-all',
                          tournamentFilter === f
                            ? 'bg-cyan-500/18 text-cyan-400 border-cyan-500/40'
                            : 'bg-white/[0.04] text-white/60 border-border hover:border-foreground/30 hover:text-white/65',
                        )}
                      >
                        {f === 'ongoing' ? '● Live' : f === 'all' ? 'All' : f.charAt(0).toUpperCase() + f.slice(1)}
                        <span className="ml-1.5 opacity-60">({count})</span>
                      </button>
                    );
                  })}
                </div>

                {filteredTournaments.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {filteredTournaments.map(t => <HubTournamentCard key={t.id} t={t} game={game} />)}
                  </div>
                ) : (
                  <EmptyState
                    icon={<Trophy className="w-12 h-12" />}
                    title="No tournaments"
                    description={`No ${tournamentFilter === 'all' ? '' : tournamentFilter + ' '}tournaments for ${game.name} yet.`}
                    action={{ label: 'Browse All Tournaments', href: '/tournaments' }}
                  />
                )}
              </div>
            )}

            {/* ── CLIPS ────────────────────────────────────────────────────── */}
            {activeTab === 'clips' && (
              <div>
                <div className="flex items-center justify-between mb-5">
                  <div>
                    <h2 className="font-orbitron font-bold text-base text-white">{game.name} Clips</h2>
                    <p className="text-xs text-white/60 mt-0.5">Best moments from the community</p>
                  </div>
                  <Button asChild size="sm" className="bg-primary text-white h-8 px-3 text-xs gap-1.5">
                    <Link to="/clips/upload"><Plus className="w-3.5 h-3.5" />Submit Clip</Link>
                  </Button>
                </div>

                {clips.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {clips.map(c => <ClipMini key={c.id} clip={c} full={false} />)}
                  </div>
                ) : (
                  <EmptyState
                    icon={<Play className="w-12 h-12" />}
                    title="No clips yet"
                    description={`Be the first to share a ${game.name} clip with the community!`}
                    action={{ label: 'Submit a Clip', href: '/clips/upload' }}
                  />
                )}
              </div>
            )}

            {/* ── LEADERBOARD ──────────────────────────────────────────────── */}
            {activeTab === 'leaderboard' && (
              <div>
                <div className="flex items-center justify-between mb-5">
                  <div>
                    <h2 className="font-orbitron font-bold text-base text-white">{game.name} Leaderboard</h2>
                    <p className="text-xs text-white/60 mt-0.5">Ranked by GamerCred & tournament wins</p>
                  </div>
                  <Badge className="bg-yellow-500/18 text-yellow-400 border-yellow-500/28 text-[11px]">
                    <Crown className="w-3 h-3 mr-1" />Top 25
                  </Badge>
                </div>

                {lbLoading ? (
                  <div className="space-y-2">
                    {[1, 2, 3, 4, 5].map(i => (
                      <div key={i} className="h-14 bg-white/[0.04] rounded-xl animate-pulse" />
                    ))}
                  </div>
                ) : leaderboard.length > 0 ? (
                  <div className="space-y-2">
                    {leaderboard.map(e => <LbRow key={e.user_id} entry={e} />)}
                  </div>
                ) : (
                  <EmptyState
                    icon={<BarChart3 className="w-12 h-12" />}
                    title="No rankings yet"
                    description="Compete in tournaments to earn GamerCred and appear here."
                    action={{ label: 'Find a Tournament', href: '/tournaments' }}
                  />
                )}
              </div>
            )}

            {/* ── CLANS ────────────────────────────────────────────────────── */}
            {activeTab === 'clans' && (
              <div>
                <div className="flex items-center justify-between mb-5">
                  <div>
                    <h2 className="font-orbitron font-bold text-base text-white">{game.name} Clans</h2>
                    <p className="text-xs text-white/60 mt-0.5">Competitive teams in this game</p>
                  </div>
                  <Button asChild size="sm" className="bg-primary text-white h-8 px-3 text-xs gap-1.5">
                    <Link to="/clubs"><Plus className="w-3.5 h-3.5" />Create Clan</Link>
                  </Button>
                </div>

                {clubs.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {clubs.map(c => <ClanCard key={c.id} club={c} />)}
                  </div>
                ) : (
                  <EmptyState
                    icon={<Swords className="w-12 h-12" />}
                    title="No clans yet"
                    description={`Start or join the first ${game.name} clan!`}
                    action={{ label: 'Browse Clubs', href: '/clubs' }}
                  />
                )}
              </div>
            )}

            {/* ── DISCUSS ──────────────────────────────────────────────────── */}
            {activeTab === 'discuss' && (
              <div>
                <div className="flex items-center justify-between mb-5">
                  <div>
                    <h2 className="font-orbitron font-bold text-base text-white">{game.name} Discussions</h2>
                    <p className="text-xs text-white/60 mt-0.5">Community conversations</p>
                  </div>
                  <Button asChild size="sm" className="bg-primary text-white h-8 px-3 text-xs gap-1.5">
                    <Link to="/community"><Plus className="w-3.5 h-3.5" />New Post</Link>
                  </Button>
                </div>

                {posts.length > 0 ? (
                  <>
                    <div className="space-y-2 mb-5">
                      {posts.map(p => <DiscussRow key={p.id} post={p} />)}
                    </div>
                    <div className="text-center">
                      <Button asChild variant="outline" size="sm" className="border-border hover:border-foreground/30 text-white/55 hover:text-white">
                        <Link to="/community">
                          View All Discussions <ChevronRight className="w-3.5 h-3.5 ml-1" />
                        </Link>
                      </Button>
                    </div>
                  </>
                ) : (
                  <EmptyState
                    icon={<MessageSquare className="w-12 h-12" />}
                    title="No discussions yet"
                    description={`Start the first conversation about ${game.name}!`}
                    action={{ label: 'Post in Community', href: '/community' }}
                  />
                )}
              </div>
            )}

          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}