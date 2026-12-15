import React from 'react';
import { Gamepad2, Trophy, Target, Shield, Swords } from 'lucide-react';

export interface Game {
  id: string;
  name: string;
  description: string;
  icon: string;
  image_url: string | null;
  logo_url: string | null;
  badge: string | null;
  player_count: number;
  tournament_count: number;
  follower_count: number;
  category: string;
  featured: boolean;
  created_at: string;
}

export interface Tournament {
  id: string;
  name: string;
  status: 'upcoming' | 'ongoing' | 'completed';
  date: string;
  prize_pool: string;
  max_players: number;
  current_players: number;
  entry_fee: string | null;
  tournament_family: string | null;
  tournament_type: string | null;
}

export interface Clip {
  id: string;
  title: string;
  object_key: string | null;
  thumbnail_key: string | null;
  likes_count: number;
  views_count: number;
  created_at: string;
  profiles: { username: string; avatar_url: string | null } | null;
}

export interface Club {
  id: string;
  name: string;
  tag: string;
  description: string;
  logo_url: string | null;
  member_count: number;
  wins: number;
  points: number;
  is_public: boolean;
  game_id: string | null;
  games: { name: string; icon: string } | null;
}

export interface Post {
  id: string;
  title: string;
  content: string;
  author: { username: string; avatar_url: string | null } | null;
  tag: string;
  likes: number;
  comments: number;
  created_at: string;
}

export interface LeaderboardEntry {
  user_id: string;
  username: string;
  avatar_url: string | null;
  gamercred: number;
  pulse_points: number;
  tournament_wins: number;
  tournaments_played: number;
  rank: number;
}

export interface GameNews {
  id: string;
  title: string;
  content: string;
  type: 'update' | 'patch_notes' | 'esports' | 'featured' | 'announcement';
  image_url: string | null;
  is_pinned: boolean;
  created_at: string;
  profiles: { username: string; avatar_url: string | null } | null;
}

export type HubTab = 'overview' | 'tournaments' | 'clips' | 'leaderboard' | 'clans' | 'discuss';
export const HUB_TAB_VALUES: HubTab[] = ['overview', 'tournaments', 'clips', 'leaderboard', 'clans', 'discuss'];
export function isHubTab(v: string | null): v is HubTab {
  return v !== null && (HUB_TAB_VALUES as string[]).includes(v);
}
export type TournamentFilter = 'all' | 'upcoming' | 'ongoing' | 'completed';

// ═══════════════════════════════════════════════════════════════════════════════
// CONSTANTS
// ═══════════════════════════════════════════════════════════════════════════════

export const BADGE_COLORS: Record<string, string> = {
  'Most Popular': 'bg-purple-500',
  Trending: 'bg-cyan-500',
  New: 'bg-pink-500',
  Featured: 'bg-yellow-500',
  Hot: 'bg-red-500',
};

export const CATEGORY_META: Record<string, { icon: React.ReactNode; label: string; accent: string }> = {
  fps:           { icon: <Target className="w-3.5 h-3.5" />, label: 'FPS',          accent: '#ef4444' },
  'battle-royale':{ icon: <Shield className="w-3.5 h-3.5" />, label: 'Battle Royale', accent: '#f97316' },
  football:      { icon: <span>⚽</span>,                      label: 'Football',      accent: '#22c55e' },
  sports:        { icon: <Trophy className="w-3.5 h-3.5" />,  label: 'Sports',        accent: '#3b82f6' },
  moba:          { icon: <Swords className="w-3.5 h-3.5" />,  label: 'MOBA',          accent: '#a855f7' },
  'card-game':   { icon: <span>🃏</span>,                      label: 'Card Game',     accent: '#eab308' },
  racing:        { icon: <span>🏎️</span>,                      label: 'Racing',        accent: '#06b6d4' },
  other:         { icon: <Gamepad2 className="w-3.5 h-3.5" />,label: 'Gaming',         accent: '#6b7280' },
};

export const NEWS_TYPE: Record<string, { label: string; cls: string }> = {
  update:       { label: 'Update',       cls: 'bg-blue-500/15 text-blue-400 border-blue-500/25'   },
  patch_notes:  { label: 'Patch Notes',  cls: 'bg-green-500/15 text-green-400 border-green-500/25' },
  esports:      { label: 'Esports',      cls: 'bg-yellow-500/15 text-yellow-400 border-yellow-500/25' },
  featured:     { label: 'Featured',     cls: 'bg-purple-500/15 text-purple-400 border-purple-500/25' },
  announcement: { label: 'Announcement', cls: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/25'   },
};

// ═══════════════════════════════════════════════════════════════════════════════
// MICRO-COMPONENTS
// ═══════════════════════════════════════════════════════════════════════════════

