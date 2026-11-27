import { motion, useScroll, useReducedMotion, useTransform } from 'framer-motion';
import { Link } from 'react-router-dom';
import { HomeSEO } from '@/components/SEO';
import { PlayerNextStepCard } from '@/components/player/PlayerNextStepCard';
import { LiveNowStrip } from '@/components/player/LiveNowStrip';
import {
  Trophy, Users, ArrowRight, Shield, Zap, Video, Crown,
  ChevronRight, Award, Calendar,
  Swords, Scale, Eye, FileCheck2, Radio,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/lib/supabase';
import { resolveGameImage } from '@/lib/gameImages';
import { PlayerCard3D } from '@/components/ui-custom/PlayerCard3D';
import { isPublicTournament, isCurrentTournament } from '@/lib/tournament/publicEvents';

// ── Static fallback & filter helpers ──────────────────────────────────────────

const HERO_GAMES = [
  { name: 'Call of Duty Mobile', tag: 'FPS / BR',      image: '/games/cod-mobile.webp' },
  { name: 'eFootball',           tag: 'Football',      image: '/games/efootball.webp' },
  { name: 'PUBG Mobile',         tag: 'Battle Royale', image: '/games/pubg.webp' },
  { name: 'Free Fire',           tag: 'Battle Royale', image: '/games/free-fire.webp' },
  { name: 'EA FC Mobile',        tag: 'Sports',        image: '/games/ea-fc.webp' },
];

const QUICK_JUMP_LINKS = [
  { id: 'arenas',   label: 'Games' },
  { id: 'products', label: 'Explore features' },
  { id: 'hosting',  label: 'Organizers' },
  { id: 'trust',    label: 'Integrity' },
];

const TIER_PRESETS = [
  { key: 'contender', label: 'Contender', username: 'LagosRookie',   cred: 780,  level: 4,  winRate: 52, wins: 6,  played: 12 },
  { key: 'verified',  label: 'Verified',  username: 'AbujaStriker',  cred: 1020, level: 9,  winRate: 64, wins: 14, played: 22 },
  { key: 'elite',     label: 'Elite',     username: 'PulseChampion', cred: 1380, level: 15, winRate: 74, wins: 28, played: 38 },
  { key: 'apex',      label: 'Apex',      username: 'NaijaApex',     cred: 1620, level: 22, winRate: 83, wins: 45, played: 54 },
] as const;

const MATCH_STEPS = [
  { step: 1, title: 'Register & Lock Slot',  desc: 'Pick a tournament, confirm your in-game tag, and reserve your bracket seed atomically.', badge: 'OPEN' },
  { step: 2, title: 'Check In & Room Code',  desc: 'Check in before match start to unlock the private lobby room code for your bracket round.', badge: 'READY' },
  { step: 3, title: 'Drop Match Proof',      desc: 'Upload your end-of-match scoreboard screenshot directly inside the match room.', badge: 'PROOF' },
  { step: 4, title: 'Verified Standing & PP', desc: 'Results lock into the leaderboard, awarding GamerCred and PulsePoints with full audit trail.', badge: 'VERIFIED' },
] as const;

const TRUST_PILLARS = [
  { icon: Shield,     title: 'Server-Verified Results',    desc: 'Every score transition and dispute is enforced by database rules and logged.' },
  { icon: Scale,      title: 'Fair Dispute Arbitration',   desc: 'Structured evidence review protects legitimate winners from false reports.' },
  { icon: Eye,        title: 'Anti-Abuse Guardrails',      desc: 'Server-side rate limits, duplicate-join prevention, and atomic bracket seating.' },
  { icon: FileCheck2, title: 'Immutable Audit Trail',      desc: 'Every tournament action and moderation decision leaves a verifiable record.' },
  { icon: Radio,      title: 'Live Bracket Progression',   desc: 'Real-time standings across Single Elim, Double Elim, Round Robin, and Battle Royale.' },
  { icon: Award,      title: 'Transparent Prize Economy',  desc: 'Clear PulsePoints accounting with protected entry pools and automatic refunds on withdrawal.' },
];

const HOSTING_FEATURES = [
  { icon: Zap,    title: 'Instant Tournament Creation', desc: 'Launch brackets, BR lobbies, or football leagues in minutes with automated seeding.' },
  { icon: Shield, title: 'Dispute Resolution Queue',    desc: 'Built-in evidence inspection and staff roles keep every event fair.' },
  { icon: Users,  title: 'Branded Organizer Teams',     desc: 'Create an organizer hub, invite co-hosts, and grow a recurring community.' },
  { icon: Award,  title: 'Verified Match Logs',         desc: 'Full match histories, proof storage, and automatic GamerCred rewards.' },
];

type LiveTournament = {
  id: string;
  name: string;
  status: string;
  date: string;
  end_date: string | null;
  prize_pool: string;
  current_players: number;
  max_players: number;
  games: { name: string; image_url: string | null } | null;
};

type HomeGameRow = {
  id: string;
  name: string;
  category: string;
  image_url: string | null;
  tournament_count: number;
};

function formatPrize(raw: string | number | null | undefined): string {
  const s = String(raw ?? '').trim();
  if (!s) return 'Free Entry';
  if (/^\d+(\.\d+)?$/.test(s)) {
    const n = Number(s);
    return n > 0 ? `${n.toLocaleString()} PP` : 'Community Cup';
  }
  return s;
}

// ── Main Landing Page ─────────────────────────────────────────────────────────

export default function Home() {
  const containerRef = useRef<HTMLDivElement>(null);
  const reducedMotion = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: containerRef, offset: ['start start', 'end end'] });
  const stageTilt = useTransform(scrollYProgress, [0, 0.25], [15, -18]);
  const stageTurn = useTransform(scrollYProgress, [0, 0.25], [-22, 22]);
  const { isAuthenticated } = useAuth();
  const [tournaments, setTournaments] = useState<LiveTournament[]>([]);
  const [homeGames, setHomeGames] = useState<HomeGameRow[]>([]);

  // Interactive Working Products Showcase state
  const [productTab, setProductTab] = useState<'tournaments' | 'playercard' | 'lifecycle'>('tournaments');
  const [selectedTier, setSelectedTier] = useState<typeof TIER_PRESETS[number]['key']>('elite');
  const [activeStep, setActiveStep] = useState<number>(3);

  useEffect(() => {
    let alive = true;
    Promise.all([
      supabase
        .from('tournaments')
        .select('id, name, status, date, end_date, prize_pool, current_players, max_players, games(name, image_url)')
        .in('status', ['ongoing', 'upcoming'])
        .order('status', { ascending: true })
        .order('current_players', { ascending: false })
        .limit(12),
      supabase
        .from('games')
        .select('id, name, category, image_url, tournament_count')
        .order('featured', { ascending: false })
        .order('player_count', { ascending: false })
        .limit(5),
    ]).then(([tRes, gRes]) => {
      if (!alive) return;
      const rawT = (tRes.data as unknown as LiveTournament[]) ?? [];
      setTournaments(rawT.filter(isPublicTournament).filter(isCurrentTournament));
      if (gRes.data) setHomeGames(gRes.data as unknown as HomeGameRow[]);
    });
    return () => { alive = false; };
  }, []);

  const featuredT = tournaments[0] ?? null;
  const tierPreset = TIER_PRESETS.find((t) => t.key === selectedTier) ?? TIER_PRESETS[2];

  return (
    <div ref={containerRef} className="min-h-screen bg-background overflow-x-hidden">
      <HomeSEO />
      <div className="mx-auto max-w-7xl px-4 sm:px-8 pt-20 relative z-20 space-y-3 empty:hidden">
        <PlayerNextStepCard />
        <LiveNowStrip />
      </div>

      <section className="mx-auto grid max-w-7xl gap-8 px-4 pb-12 pt-24 sm:px-8 lg:grid-cols-[0.9fr_1.1fr] lg:items-center lg:gap-16 lg:pb-20 lg:pt-32">
        <div>
          <p className="mb-4 text-sm font-semibold text-primary">Mobile esports across Africa</p>
          <h1 className="max-w-xl text-5xl font-bold leading-[0.98] tracking-tight sm:text-6xl lg:text-7xl">
            Your next match starts here.
          </h1>
          <p className="mt-5 max-w-md text-base leading-relaxed text-muted-foreground sm:text-lg">
            Find a tournament for your game, bring your squad, and climb the rankings with verified results.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Button asChild size="lg" className="min-h-12">
              <Link to="/tournaments">Explore tournaments <ArrowRight className="ml-2 size-4" /></Link>
            </Button>
            <Button asChild size="lg" variant="outline" className="min-h-12">
              <Link to={isAuthenticated ? '/profile' : '/register'}>{isAuthenticated ? 'My profile' : 'Join free'}</Link>
            </Button>
          </div>
          <nav aria-label="Explore PulsePlay" className="mt-7 hidden flex-wrap gap-5 text-sm text-muted-foreground lg:flex">
            {QUICK_JUMP_LINKS.map(({ id, label }) => <a key={id} href={'#' + id} className="py-2 hover:text-foreground">{label}</a>)}
          </nav>
        </div>

        <div className="flex flex-col overflow-hidden rounded-3xl border border-border bg-card">
          <div className="relative order-last flex h-40 items-center justify-center overflow-hidden border-t border-border bg-[#0b1220] [perspective:950px] sm:h-56 lg:order-first lg:h-72 lg:border-t-0" aria-hidden="true">
            <motion.div style={reducedMotion ? undefined : { rotateX: stageTilt, rotateY: stageTurn }}
              className="relative grid h-36 w-36 place-items-center [transform-style:preserve-3d] sm:h-48 sm:w-48">
              <div className="absolute inset-0 rounded-[30%] border border-sky-400/60 bg-sky-500/10 [transform:rotateZ(45deg)_translateZ(-32px)]" />
              <div className="absolute inset-3 rounded-[30%] border border-sky-300/50 bg-blue-600/20 [transform:rotateZ(45deg)]" />
              <div className="grid size-20 place-items-center rounded-3xl border border-sky-300/70 bg-gradient-to-br from-blue-500 to-blue-950 text-white shadow-xl [transform:translateZ(34px)] sm:size-28">
                <Trophy className="size-9 sm:size-12" />
              </div>
            </motion.div>
          </div>
          <Link to={featuredT ? '/tournaments/' + featuredT.id : '/tournaments'}
            className="flex min-h-24 items-center justify-between gap-4 p-4 hover:bg-accent sm:p-6 lg:border-t lg:border-border">
            <div>
              <p className="text-sm font-semibold text-primary">
                {featuredT?.status === 'ongoing' ? 'Live tournament' : featuredT ? 'Upcoming tournament' : 'Tournament directory'}
              </p>
              <p className="mt-1 text-lg font-bold">{featuredT?.name ?? 'Browse tournaments'}</p>
              {featuredT && <p className="mt-1 text-sm text-muted-foreground">
                {featuredT.games?.name ?? 'Mobile esports'} · {new Date(featuredT.date).toLocaleDateString()} · {featuredT.current_players}/{featuredT.max_players} slots
              </p>}
            </div>
            <ArrowRight aria-hidden="true" className="size-5 shrink-0 text-primary" />
          </Link>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════════════════════════
          2. CHOOSE YOUR ARENA — 5-Title Game Key-Art Strip (High-Contrast Scrims)
          ═══════════════════════════════════════════════════════════════════════ */}
      <section id="arenas" className="py-12 border-y border-border/60 bg-card/30 scroll-mt-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between mb-6 gap-4">
            <div>
              <h2 className="font-orbitron text-xl sm:text-2xl font-bold text-white">Choose Your Arena</h2>
              <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
                Jump straight into official game hubs, brackets, and leaderboards
              </p>
            </div>
            <Button asChild variant="ghost" size="sm" className="text-sky-400 hover:text-sky-300 min-h-[44px]">
              <Link to="/games">
                All Games <ChevronRight className="w-4 h-4 ml-1" />
              </Link>
            </Button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
            {(homeGames.length > 0
              ? homeGames.map((g) => ({
                  key: g.id,
                  name: g.name,
                  tag: g.category,
                  image: resolveGameImage(g.name, g.image_url) ?? '/games/cod-mobile.webp',
                  href: `/games/${g.id}`,
                  meta: `${g.tournament_count ?? 0} events`,
                }))
              : HERO_GAMES.map((g) => ({
                  key: g.name,
                  name: g.name,
                  tag: g.tag,
                  image: g.image,
                  href: '/games',
                  meta: 'Open Hub',
                }))
            ).map((g, idx) => (
              <motion.div
                key={g.key}
                initial={{ opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.4, delay: idx * 0.05 }}
              >
                <Link
                  to={g.href}
                  className="group relative rounded-2xl overflow-hidden border border-border bg-card aspect-[16/10] flex flex-col justify-end p-3.5 hover:border-primary/70 transition-all shadow-raised"
                >
                  <img
                    src={g.image}
                    alt={g.name}
                    loading="lazy"
                    className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                  />
                  {/* Strong high-contrast dark scrim so text never collides with bright logos */}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/70 to-black/20" />
                  <div className="relative z-10">
                    <span className="inline-block text-[11px] uppercase tracking-wider text-sky-300 font-semibold">
                      {g.tag}
                    </span>
                    <div className="font-semibold text-sm text-white truncate drop-shadow-sm">{g.name}</div>
                    <div className="text-[11px] text-white/75 inline-flex items-center gap-1 mt-0.5">
                      <Calendar className="w-3 h-3" />
                      {g.meta}
                    </div>
                  </div>
                </Link>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════════════════════════
          3. WORKING PRODUCTS SHOWCASE — Interactive Live Previews
          ═══════════════════════════════════════════════════════════════════════ */}
      <section id="products" className="py-16 sm:py-24 scroll-mt-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.25 }}
            transition={{ duration: 0.45 }}
            className="text-center max-w-2xl mx-auto mb-10"
          >
            <span className="text-xs font-semibold uppercase tracking-widest text-sky-400 block mb-2">
              Working Products
            </span>
            <h2 className="font-orbitron text-3xl sm:text-4xl font-bold text-white mb-3">
              Built for Real Competition
            </h2>
            <p className="text-muted-foreground text-sm sm:text-base">
              Interact with live tournaments, tilt your 3D GamerCred player card, and inspect how every match is verified.
            </p>
          </motion.div>

          {/* Interactive Product Tabs */}
          <div className="flex justify-center mb-8">
            <div role="tablist" aria-label="PulsePlay products" className="inline-flex flex-wrap justify-center gap-1.5 p-1.5 rounded-2xl bg-card border border-border">
              {[
                { id: 'tournaments' as const, label: 'Live Tournaments', icon: Trophy },
                { id: 'playercard'  as const, label: '3D Player Card',   icon: Crown },
                { id: 'lifecycle'   as const, label: 'Match Lifecycle',  icon: Swords },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={productTab === t.id}
                  onClick={() => setProductTab(t.id)}
                  className={`inline-flex items-center gap-2 px-4 min-h-[44px] rounded-xl text-xs sm:text-sm font-semibold transition-all ${
                    productTab === t.id
                      ? 'bg-primary text-white shadow-raised'
                      : 'text-muted-foreground hover:text-white hover:bg-white/5'
                  }`}
                >
                  <t.icon className="w-4 h-4" />
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {/* Tab Panel 1: Live Tournaments */}
          {productTab === 'tournaments' && (
            <motion.div
              key="tab-tournaments"
              role="tabpanel"
              aria-label="Live Tournaments"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3 }}
              className="space-y-6"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {(tournaments.length > 0 ? tournaments.slice(0, 3) : []).map((t) => {
                  const img = resolveGameImage(t.games?.name ?? '', t.games?.image_url) ?? '/games/cod-mobile.webp';
                  return (
                    <Link
                      key={t.id}
                      to={`/tournaments/${t.id}`}
                      className="group rounded-2xl border border-border bg-card overflow-hidden hover:border-primary/60 transition-all flex flex-col"
                    >
                      <div className="relative h-36 overflow-hidden">
                        <img src={img} alt={t.games?.name ?? t.name} loading="lazy" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-black/15" />
                        <span className={`absolute top-3 left-3 px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase ${
                          t.status === 'ongoing' ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40' : 'bg-sky-500/20 text-sky-300 border border-sky-500/40'
                        }`}>
                          {t.status === 'ongoing' ? 'Live' : 'Open'}
                        </span>
                        <div className="absolute bottom-3 left-3 right-3">
                          <div className="text-[11px] text-white/70">{t.games?.name ?? 'Tournament'}</div>
                          <div className="font-semibold text-sm text-white truncate">{t.name}</div>
                        </div>
                      </div>
                      <div className="p-4 flex items-center justify-between text-xs">
                        <span className="font-bold text-amber-400 tabular-nums">{formatPrize(t.prize_pool)}</span>
                        <span className="text-muted-foreground tabular-nums">{t.current_players}/{t.max_players} players</span>
                      </div>
                    </Link>
                  );
                })}
                {tournaments.length === 0 && (
                  <div className="sm:col-span-2 lg:col-span-3 rounded-2xl border border-border bg-card p-8 text-center">
                    <Trophy className="w-8 h-8 text-sky-400 mx-auto mb-3" />
                    <p className="text-white font-semibold mb-1">Tournaments Open Daily</p>
                    <p className="text-xs text-muted-foreground mb-4">Explore upcoming mobile cups across eFootball, CODM, PUBG Mobile, and Free Fire.</p>
                    <Button asChild className="bg-primary text-white">
                      <Link to="/tournaments">Browse All Tournaments</Link>
                    </Button>
                  </div>
                )}
              </div>
              <div className="text-center">
                <Button asChild variant="outline" className="border-border hover:bg-card min-h-[44px] px-6 rounded-xl">
                  <Link to="/tournaments">
                    View All Tournaments <ArrowRight className="w-4 h-4 ml-2" />
                  </Link>
                </Button>
              </div>
            </motion.div>
          )}

          {/* Tab Panel 2: Interactive 3D GamerCred Player Card */}
          {productTab === 'playercard' && (
            <motion.div
              key="tab-playercard"
              role="tabpanel"
              aria-label="3D Player Card"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3 }}
              className="rounded-3xl border border-border bg-card/70 p-6 sm:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center"
            >
              <div className="lg:col-span-5 flex justify-center">
                <PlayerCard3D
                  username={tierPreset.username}
                  gamerCred={tierPreset.cred}
                  level={tierPreset.level}
                  winRate={tierPreset.winRate}
                  wins={tierPreset.wins}
                  matchesPlayed={tierPreset.played}
                  region="NG"
                  verified={tierPreset.cred >= 900}
                />
              </div>
              <div className="lg:col-span-7 space-y-5">
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                    Interactive 3D Identity
                  </span>
                  <h3 className="font-orbitron text-2xl sm:text-3xl font-bold text-white mt-1">
                    Your Reputation, Earned in the Bracket
                  </h3>
                  <p className="text-sm sm:text-base text-muted-foreground mt-2 leading-relaxed">
                    Hover or drag across the card to inspect the 3D holographic sheen. Every verified match updates your GamerCred OVR rating, tier crest, and head-to-head rivalry stats.
                  </p>
                </div>

                {/* Live Tier Preview Switcher */}
                <div>
                  <p className="text-xs text-muted-foreground mb-2">Preview GamerCred tiers:</p>
                  <div className="flex flex-wrap gap-2">
                    {TIER_PRESETS.map((tier) => (
                      <button
                        key={tier.key}
                        type="button"
                        onClick={() => setSelectedTier(tier.key)}
                        className={`px-3.5 min-h-[40px] rounded-xl text-xs font-semibold border transition-all ${
                          selectedTier === tier.key
                            ? 'bg-primary text-white border-primary'
                            : 'bg-background border-border text-muted-foreground hover:text-white'
                        }`}
                      >
                        {tier.label} ({tier.cred} GC)
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap gap-3 pt-1">
                  <Button asChild className="bg-primary text-white min-h-[44px] px-6 rounded-xl">
                    <Link to={isAuthenticated ? '/profile' : '/register'}>
                      {isAuthenticated ? 'View Your 3D Card' : 'Claim Your Player Card'}
                      <ArrowRight className="w-4 h-4 ml-2" />
                    </Link>
                  </Button>
                  <Button asChild variant="outline" className="border-border min-h-[44px] px-5 rounded-xl">
                    <Link to="/clubs">Explore Clubs</Link>
                  </Button>
                </div>
              </div>
            </motion.div>
          )}

          {/* Tab Panel 3: Interactive 4-Step Match Lifecycle */}
          {productTab === 'lifecycle' && (
            <motion.div
              key="tab-lifecycle"
              role="tabpanel"
              aria-label="Match Lifecycle"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.3 }}
              className="rounded-3xl border border-border bg-card/70 p-6 sm:p-8"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
                {MATCH_STEPS.map((item) => {
                  const active = activeStep === item.step;
                  return (
                    <button
                      key={item.step}
                      type="button"
                      onClick={() => setActiveStep(item.step)}
                      className={`text-left p-4 rounded-2xl border transition-all ${
                        active
                          ? 'bg-primary/15 border-primary text-white'
                          : 'bg-background/60 border-border text-muted-foreground hover:text-white hover:border-foreground/30'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-2">
                        <span className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${
                          active ? 'bg-primary text-white' : 'bg-white/10 text-white/70'
                        }`}>
                          {item.step}
                        </span>
                        <span className="text-[11px] font-mono text-sky-300">{item.badge}</span>
                      </div>
                      <div className="font-semibold text-sm text-white mb-1">{item.title}</div>
                      <p className="text-xs text-muted-foreground leading-relaxed">{item.desc}</p>
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-border">
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Video className="w-4 h-4 text-sky-400" />
                  <span>Also share gameplay highlights in <Link to="/clips" className="text-sky-400 hover:underline">Clip of the Week</Link> and connect in <Link to="/community" className="text-sky-400 hover:underline">Community</Link>.</span>
                </div>
                <Button asChild size="sm" className="bg-primary text-white min-h-[44px] px-5 rounded-xl">
                  <Link to="/tournaments">Try a Live Bracket <ArrowRight className="w-4 h-4 ml-1.5" /></Link>
                </Button>
              </div>
            </motion.div>
          )}
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════════════════════════
          4. ORGANIZER HUB & BESPOKE INTEGRITY SECTION
          ═══════════════════════════════════════════════════════════════════════ */}
      <section id="hosting" className="py-16 sm:py-24 border-t border-border/60 scroll-mt-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid lg:grid-cols-12 gap-10 items-center">
            <motion.div
              initial={{ opacity: 0, x: -20 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true, amount: 0.25 }}
              transition={{ duration: 0.5 }}
              className="lg:col-span-7"
            >
              <span className="text-xs font-semibold uppercase tracking-widest text-sky-400 block mb-2">
                For Organizers &amp; Communities
              </span>
              <h2 className="font-orbitron text-3xl sm:text-4xl font-bold text-white mb-4">
                Host Pro-Grade Mobile Cups
              </h2>
              <p className="text-muted-foreground text-sm sm:text-base mb-7 max-w-xl leading-relaxed">
                Run automated brackets, Battle Royale lobbies, or football leagues with built-in proof review and staff permissions.
              </p>

              <div className="grid sm:grid-cols-2 gap-3.5">
                {HOSTING_FEATURES.map((f) => (
                  <div key={f.title} className="p-4 rounded-2xl bg-card border border-border flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-primary/15 border border-primary/25 flex items-center justify-center flex-shrink-0">
                      <f.icon className="w-5 h-5 text-sky-400" />
                    </div>
                    <div>
                      <h3 className="font-semibold text-sm text-white mb-1">{f.title}</h3>
                      <p className="text-xs text-muted-foreground leading-relaxed">{f.desc}</p>
                    </div>
                  </div>
                ))}
              </div>
            </motion.div>

            <motion.div
              initial={{ opacity: 0, x: 20 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true, amount: 0.25 }}
              transition={{ duration: 0.5 }}
              className="lg:col-span-5"
            >
              <div className="p-7 sm:p-8 rounded-3xl bg-card border border-border shadow-float">
                <div className="w-12 h-12 rounded-2xl bg-primary flex items-center justify-center mb-5">
                  <Crown className="w-6 h-6 text-white" />
                </div>
                <h3 className="font-orbitron text-xl font-bold text-white mb-2">Ready to Host?</h3>
                <p className="text-sm text-muted-foreground mb-6 leading-relaxed">
                  Create your organizer brand, invite moderators, and launch your first verified tournament in minutes.
                </p>
                <div className="space-y-2.5">
                  <Button asChild size="lg" className="w-full bg-primary text-white font-semibold h-12 rounded-xl">
                    <Link to="/tournaments/create">
                      Launch a Tournament <ArrowRight className="w-4 h-4 ml-2" />
                    </Link>
                  </Button>
                  <Button asChild variant="outline" size="lg" className="w-full border-border h-12 rounded-xl">
                    <Link to="/organizers">Explore Organizers</Link>
                  </Button>
                </div>
              </div>
            </motion.div>
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════════════════════════
          5. TRUST & INTEGRITY — Bespoke Icons Per Pillar
          ═══════════════════════════════════════════════════════════════════════ */}
      <section id="trust" className="py-16 sm:py-24 border-t border-border/60 bg-card/20 scroll-mt-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-10">
            <span className="text-xs font-semibold uppercase tracking-widest text-emerald-400 block mb-2">
              Competitive Integrity
            </span>
            <h2 className="font-orbitron text-3xl sm:text-4xl font-bold text-white mb-3">
              Fair Play, Enforced by Code
            </h2>
            <p className="text-sm sm:text-base text-muted-foreground">
              Every match, balance update, and bracket seed runs through audited server rules.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {TRUST_PILLARS.map((item, idx) => (
              <motion.div
                key={item.title}
                initial={{ opacity: 0, y: 16 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.4, delay: idx * 0.04 }}
                className="p-5 rounded-2xl bg-card border border-border"
              >
                <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center mb-3.5">
                  <item.icon className="w-5 h-5 text-emerald-400" />
                </div>
                <h3 className="font-semibold text-sm text-white mb-1">{item.title}</h3>
                <p className="text-xs text-muted-foreground leading-relaxed">{item.desc}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════════════════════════════════
          6. FINAL CTA BAND
          ═══════════════════════════════════════════════════════════════════════ */}
      <section className="py-16 sm:py-20">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 text-center">
          <div className="p-8 sm:p-12 rounded-3xl bg-card border border-border shadow-float">
            <h2 className="font-orbitron text-2xl sm:text-4xl font-bold text-white mb-3">
              Ready to Enter the Arena?
            </h2>
            <p className="text-sm sm:text-base text-muted-foreground max-w-lg mx-auto mb-7">
              Join players across Nigeria competing in verified mobile tournaments every week.
            </p>
            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <Button asChild size="lg" className="bg-primary text-white font-semibold h-12 px-8 rounded-xl">
                <Link to={isAuthenticated ? '/tournaments' : '/register'}>
                  {isAuthenticated ? 'Browse Live Tournaments' : 'Create Free Account'}
                  <ArrowRight className="w-4 h-4 ml-2" />
                </Link>
              </Button>
              <Button asChild variant="outline" size="lg" className="border-border h-12 px-7 rounded-xl">
                <Link to="/games">Explore Games</Link>
              </Button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
