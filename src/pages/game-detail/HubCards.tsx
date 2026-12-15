import React from 'react';
import { motion } from 'framer-motion';
import { Link } from 'react-router-dom';
import { Trophy, Users, Calendar, MessageSquare, Play, Heart, Medal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { format, formatDistanceToNow } from 'date-fns';
import { cn } from '@/lib/utils';
import { NEWS_TYPE, type Clip, type Club, type Game, type GameNews, type LeaderboardEntry, type Post, type Tournament } from './types';

export function StatPill({ icon, value, label }: { icon: React.ReactNode; value: string | number; label: string }) {
  const display = typeof value === 'number' && value >= 1000
    ? `${(value / 1000).toFixed(1)}K`
    : String(value);
  return (
    <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/[0.06] border border-border select-none">
      <span className="text-cyan-400">{icon}</span>
      <span className="text-xs font-bold text-white">{display}</span>
      <span className="text-xs text-white/60">{label}</span>
    </div>
  );
}

export function EmptyState({
  icon, title, description, action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: { label: string; href: string };
}) {
  return (
    <div className="text-center py-16">
      <div className="text-white/50 mb-4 flex justify-center">{icon}</div>
      <h3 className="font-orbitron font-bold text-sm text-white mb-1.5">{title}</h3>
      <p className="text-white/60 text-xs max-w-xs mx-auto mb-4">{description}</p>
      {action && (
        <Button asChild size="sm" variant="outline" className="border-border hover:border-foreground/30 text-white/60 hover:text-white">
          <Link to={action.href}>{action.label}</Link>
        </Button>
      )}
    </div>
  );
}

// ── Tournament card ───────────────────────────────────────────────────────────
export function HubTournamentCard({ t, game }: { t: Tournament; game: Game }) {
  const STATUS = {
    upcoming:  { label: 'Upcoming', cls: 'text-cyan-400 bg-cyan-500/12 border-cyan-500/25' },
    ongoing:   { label: '● LIVE',   cls: 'text-green-400 bg-green-500/12 border-green-500/25 animate-pulse' },
    completed: { label: 'Ended',    cls: 'text-white/60 bg-white/5 border-border' },
  };
  const s = STATUS[t.status] ?? STATUS.upcoming;
  const fill = Math.min(100, Math.round((t.current_players / t.max_players) * 100));
  const isLeague = t.tournament_family === 'football' || t.tournament_family === 'league';

  return (
    <Link to={`/tournaments/${t.id}`}>
      <motion.div
        whileHover={{ y: -3, scale: 1.01 }}
        transition={{ type: 'spring', stiffness: 400, damping: 25 }}
        className="rounded-2xl bg-white/[0.03] border border-border hover:border-cyan-500/30 hover:bg-white/[0.055] p-4 transition-colors group cursor-pointer"
      >
        <div className="flex items-start justify-between mb-3">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-lg flex-shrink-0">{game.icon}</span>
            <div className="min-w-0">
              {isLeague && (
                <div className="text-[11px] text-purple-400 font-bold uppercase tracking-widest mb-0.5">
                  {t.tournament_family === 'football' ? 'Football League' : 'League'}
                </div>
              )}
            </div>
          </div>
          <span className={cn('text-[11px] px-2 py-0.5 rounded-full border font-semibold flex-shrink-0', s.cls)}>
            {s.label}
          </span>
        </div>

        <h3 className="font-orbitron font-bold text-sm text-white mb-2 group-hover:text-cyan-400 transition-colors line-clamp-2 leading-snug">
          {t.name}
        </h3>

        <div className="flex items-center gap-3 text-[11px] text-white/60 mb-3">
          <span className="flex items-center gap-1">
            <Trophy className="w-3 h-3 text-yellow-400" />
            {t.prize_pool}
          </span>
          <span className="flex items-center gap-1">
            <Calendar className="w-3 h-3" />
            {format(new Date(t.date), 'MMM d, yyyy')}
          </span>
        </div>

        <div className="space-y-1">
          <div className="flex justify-between text-[11px] text-white/60">
            <span>{t.current_players}/{t.max_players} players</span>
            <span>{fill}%</span>
          </div>
          <div className="h-1 rounded-full bg-white/[0.08] overflow-hidden">
            <div
              className="h-full rounded-full bg-primary transition-all duration-500"
              style={{ width: `${fill}%` }}
            />
          </div>
        </div>
      </motion.div>
    </Link>
  );
}

// ── Leaderboard row ───────────────────────────────────────────────────────────
export function LbRow({ entry }: { entry: LeaderboardEntry }) {
  const MEDAL = ['text-yellow-400', 'text-foreground/85', 'text-amber-600'];
  const isTop3 = entry.rank <= 3;
  return (
    <motion.div
      initial={{ opacity: 0, x: -8 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ delay: entry.rank * 0.03, duration: 0.2 }}
      className={cn(
        'flex items-center gap-3 p-3 rounded-xl border transition-colors',
        entry.rank === 1
          ? 'bg-yellow-500/6 border-yellow-500/18'
          : 'bg-white/[0.02] border-border hover:border-foreground/30',
      )}
    >
      <div className="w-7 text-center flex-shrink-0">
        {isTop3
          ? <Medal className={cn('w-4 h-4 mx-auto', MEDAL[entry.rank - 1])} />
          : <span className="text-[11px] text-white/60 font-mono font-bold">{entry.rank}</span>
        }
      </div>
      <Avatar className="h-8 w-8 flex-shrink-0">
        <AvatarImage src={entry.avatar_url ?? undefined} alt="" />
        <AvatarFallback className="bg-primary text-white text-[11px] font-bold">
          {entry.username?.[0]?.toUpperCase() ?? '?'}
        </AvatarFallback>
      </Avatar>
      <div className="flex-1 min-w-0">
        <div className="text-sm font-semibold text-white truncate leading-none mb-0.5">{entry.username}</div>
        <div className="text-[11px] text-white/60">
          {entry.tournaments_played} {entry.tournaments_played === 1 ? 'tournament' : 'tournaments'}
        </div>
      </div>
      <div className="text-right flex-shrink-0">
        <div className="text-sm font-bold text-cyan-400 tabular-nums">
          {(entry.gamercred ?? 0).toLocaleString()}
        </div>
        <div className="text-[11px] text-white/60 uppercase tracking-wider">GamerCred</div>
      </div>
      {entry.tournament_wins > 0 && (
        <div className="flex-shrink-0 px-2 py-0.5 rounded-full bg-yellow-500/12 border border-yellow-500/22">
          <span className="text-[11px] text-yellow-400 font-bold">🏆 {entry.tournament_wins}W</span>
        </div>
      )}
    </motion.div>
  );
}

// ── Clan card ─────────────────────────────────────────────────────────────────
export function ClanCard({ club }: { club: Club }) {
  return (
    <Link to="/clubs">
      <motion.div
        whileHover={{ y: -3 }}
        transition={{ type: 'spring', stiffness: 400, damping: 25 }}
        className="rounded-2xl bg-white/[0.03] border border-border hover:border-purple-500/30 p-4 transition-colors group"
      >
        <div className="flex items-center gap-3 mb-3">
          <div className="w-12 h-12 rounded-xl overflow-hidden bg-foreground/[0.04] border border-border flex items-center justify-center flex-shrink-0">
            {club.logo_url
              ? <img src={club.logo_url} alt={club.name} className="w-full h-full object-cover" />
              : <span className="font-orbitron font-black text-white text-base">{club.tag?.[0] ?? '?'}</span>
            }
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] text-purple-400 font-bold tracking-wider mb-0.5">[{club.tag}]</div>
            <div className="text-sm font-bold text-white group-hover:text-purple-300 transition-colors truncate">
              {club.name}
            </div>
          </div>
        </div>

        {club.description && (
          <p className="text-[11px] text-white/60 line-clamp-2 mb-3 leading-relaxed">{club.description}</p>
        )}

        <div className="flex items-center justify-between pt-2 border-t border-border">
          <div className="flex items-center gap-3 text-[11px] text-white/60">
            <span className="flex items-center gap-1">
              <Users className="w-3 h-3" />{club.member_count}
            </span>
            {club.wins > 0 && (
              <span className="flex items-center gap-1">
                <Trophy className="w-3 h-3 text-yellow-500/70" />{club.wins}W
              </span>
            )}
          </div>
          <span className={cn(
            'text-[11px] px-2 py-0.5 rounded-full border font-semibold',
            club.is_public
              ? 'text-green-400 bg-green-500/12 border-green-500/22'
              : 'text-white/60 bg-white/5 border-border'
          )}>
            {club.is_public ? 'Open' : 'Invite Only'}
          </span>
        </div>
      </motion.div>
    </Link>
  );
}

// ── News card ─────────────────────────────────────────────────────────────────
export function NewsCard({ news }: { news: GameNews }) {
  const t = NEWS_TYPE[news.type] ?? NEWS_TYPE.announcement;
  return (
    <div className="flex gap-3 p-3.5 rounded-xl bg-white/[0.025] border border-border hover:border-foreground/30 transition-colors">
      {news.is_pinned && <div className="w-0.5 rounded-full bg-cyan-400 flex-shrink-0" />}
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 mb-1.5 flex-wrap">
          <span className={cn('text-[11px] px-2 py-0.5 rounded-full border font-bold', t.cls)}>{t.label}</span>
          {news.is_pinned && <span className="text-[11px] text-cyan-400 font-bold">📌 Pinned</span>}
          <span className="text-[11px] text-white/60 ml-auto">
            {formatDistanceToNow(new Date(news.created_at), { addSuffix: true })}
          </span>
        </div>
        <h4 className="text-sm font-semibold text-white mb-0.5 line-clamp-1">{news.title}</h4>
        <p className="text-[11px] text-white/60 line-clamp-2 leading-relaxed">{news.content}</p>
      </div>
    </div>
  );
}

// ── Mini clip card ────────────────────────────────────────────────────────────
export function ClipMini({ clip, full = false }: { clip: Clip; full?: boolean }) {
  return (
    <Link to="/clips">
      <motion.div
        whileHover={{ scale: 1.02 }}
        transition={{ type: 'spring', stiffness: 400, damping: 25 }}
        className={cn(
          'rounded-xl overflow-hidden bg-white/[0.04] border border-border',
          'hover:border-cyan-500/30 transition-colors group',
          full && 'flex gap-3 p-3 rounded-2xl',
        )}
      >
        <div className={cn(
          'bg-foreground/[0.04] flex items-center justify-center relative overflow-hidden',
          full ? 'w-20 h-14 rounded-lg flex-shrink-0' : 'aspect-video',
        )}>
          <Play className="w-6 h-6 text-white/50 group-hover:text-white transition-colors" />
          <div className="absolute inset-0 bg-black/20 group-hover:bg-transparent transition-all" />
        </div>
        <div className={cn('p-2.5', full && 'flex-1 min-w-0 p-0')}>
          <h4 className="text-xs font-semibold text-white line-clamp-1 mb-1">{clip.title}</h4>
          <div className="flex items-center justify-between text-[11px] text-white/60">
            <span>{clip.profiles?.username ?? 'Player'}</span>
            <span className="flex items-center gap-1">
              <Heart className="w-3 h-3 text-pink-400/80" />{clip.likes_count}
            </span>
          </div>
        </div>
      </motion.div>
    </Link>
  );
}

// ── Discussion post row ───────────────────────────────────────────────────────
export function DiscussRow({ post }: { post: Post }) {
  return (
    <Link to="/community">
      <div className="flex gap-3 p-4 rounded-xl bg-white/[0.025] border border-border hover:border-foreground/30 transition-colors group">
        <Avatar className="h-8 w-8 flex-shrink-0 mt-0.5">
          <AvatarImage src={post.author?.avatar_url ?? undefined} alt="" />
          <AvatarFallback className="bg-primary text-white text-[11px] font-bold">
            {post.author?.username?.[0]?.toUpperCase() ?? '?'}
          </AvatarFallback>
        </Avatar>
        <div className="flex-1 min-w-0">
          <h4 className="text-sm font-semibold text-white group-hover:text-cyan-400 transition-colors line-clamp-1 mb-0.5">
            {post.title}
          </h4>
          <p className="text-[11px] text-white/60 line-clamp-1 mb-1.5">{post.content}</p>
          <div className="flex items-center gap-3 text-[11px] text-white/60">
            <span>{post.author?.username}</span>
            <span className="flex items-center gap-1"><Heart className="w-2.5 h-2.5" />{post.likes}</span>
            <span className="flex items-center gap-1"><MessageSquare className="w-2.5 h-2.5" />{post.comments}</span>
            <span className="ml-auto">{formatDistanceToNow(new Date(post.created_at), { addSuffix: true })}</span>
          </div>
        </div>
      </div>
    </Link>
  );
}

// ── Skeleton ──────────────────────────────────────────────────────────────────
export function GameHubSkeleton() {
  return (
    <div className="min-h-screen pt-16 sm:pt-20 pb-16 animate-pulse">
      <div className="h-56 bg-white/[0.04]" />
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-6">
        <div className="h-5 bg-white/5 rounded w-32 mb-2" />
        <div className="h-8 bg-white/5 rounded w-56 mb-3" />
        <div className="flex gap-2 mb-6">
          {[1, 2, 3].map(i => <div key={i} className="h-7 bg-white/5 rounded-full w-24" />)}
        </div>
        <div className="flex gap-1 mb-8">
          {[1, 2, 3, 4, 5, 6].map(i => <div key={i} className="h-9 bg-white/5 rounded-lg w-28" />)}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map(i => <div key={i} className="h-40 bg-white/[0.04] rounded-2xl" />)}
        </div>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
// MAIN COMPONENT
// ═══════════════════════════════════════════════════════════════════════════════

