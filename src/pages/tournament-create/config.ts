import { Building2, Info, CheckCircle, Gamepad2, Calendar, DollarSign } from 'lucide-react';

export type Game = { id: string; name: string; icon: string; logo_url: string | null; category: string };
export type TournamentType = 'esports' | 'football' | 'league' | 'battle_royale';
export type BracketType = 'single_elimination' | 'double_elimination' | 'swiss' | 'round_robin' | 'ladder';
export type FootballType = 'league' | 'group_stage' | 'group_knockout' | 'knockout';
export type BRFormat = 'pubg_style' | 'free_fire' | 'codm_br' | 'codm_mp';

export interface TournamentForm {
  // Step 1: Organizer
  organizer_id: string;
  
  // Step 2: Game & Type
  game_id: string;
  tournament_family: TournamentType;
  tournament_type: BracketType | FootballType | BRFormat;

  // Battle Royale-specific
  br_preset?: BRFormat;
  br_kill_points?: number;
  br_games_per_session?: number;
  
  // Step 3: Basic Info
  name: string;
  description: string;
  format: 'best_of_1' | 'best_of_3' | 'best_of_5';
  max_players: number;
  team_size: number;
  
  // Step 4: Schedule
  date: string;
  registration_closes: string;
  check_in_open: string;
  check_in_close: string;
  timezone: string;
  
  // Step 5: Prizes & Entry
  entry_fee: number;
  prize_amount: number;
  currency: string;
  
  // Step 6: Rules & Settings
  rules: string;
  is_public: boolean;
  requires_check_in: boolean;
  
  // Football-specific
  season_name?: string;
  season_year?: number;
  rounds_count?: number;
  home_and_away?: boolean;
}

export const BR_PRESETS: Record<BRFormat, {
  label: string; emoji: string; description: string;
  kill_points: number; placement_points: number[]; game_mode: string;
  games_per_session: number; rules: string;
}> = {
  pubg_style: {
    label: 'PUBG Style',
    emoji: '🐔',
    description: 'Classic PUBG/BGMI scoring — Chicken Dinners & kill points',
    kill_points: 1,
    placement_points: [10, 6, 5, 4, 3, 2, 2, 2, 1, 1, 1, 1, 0],
    game_mode: 'TPP/FPP',
    games_per_session: 4,
    rules: `🎮 PUBG / BGMI Tournament Rules

• Format: ${4} games per session, best overall score wins
• Scoring: Placement Points + Kill Points
• #1 (Chicken Dinner) = 10 pts · #2 = 6 pts · #3 = 5 pts · #4 = 4 pts · #5 = 3 pts · #6-8 = 2 pts · #9-12 = 1 pt
• Kill Points: 1 pt per kill
• Screenshot of final scoreboard required as proof
• Results must be submitted within 30 minutes of game end
• Disputes reviewed by admin within 24 hours
• Any form of cheating or teaming = immediate disqualification`,
  },
  free_fire: {
    label: 'Free Fire',
    emoji: '🐔',
    description: 'Free Fire / FF Max scoring — Booyah points system',
    kill_points: 1,
    placement_points: [12, 9, 7, 5, 4, 3, 3, 2, 2, 1, 1, 1, 0],
    game_mode: 'Battle Royale',
    games_per_session: 4,
    rules: `🎮 Free Fire / FF Max Tournament Rules

• Format: ${4} games per session, highest total score wins
• Scoring: Placement Points + Kill Points
• Booyah (#1) = 12 pts · #2 = 9 pts · #3 = 7 pts · #4 = 5 pts · #5 = 4 pts · #6-7 = 3 pts · #8-9 = 2 pts · #10-12 = 1 pt
• Kill Points: 1 pt per kill
• Full scoreboard screenshot mandatory — must show IGN + kills + placement
• Submit within 20 minutes of match end
• No squad members from other teams (teaming = DQ)
• Hacking/cheating = permanent ban from all PulsePlay tournaments`,
  },
  codm_br: {
    label: 'CODM Battle Royale',
    emoji: '🏆',
    description: 'Call of Duty Mobile BR — Victory Royale scoring',
    kill_points: 1,
    placement_points: [10, 7, 5, 4, 3, 2, 2, 1, 1, 1, 0, 0, 0],
    game_mode: 'BR',
    games_per_session: 4,
    rules: `🎮 Call of Duty Mobile — Battle Royale Rules

• Format: ${4} games per session
• Scoring: Placement + Kill Points
• Victory Royale (#1) = 10 pts · #2 = 7 pts · #3 = 5 pts · #4 = 4 pts · #5 = 3 pts · #6-7 = 2 pts · #8-10 = 1 pt
• Kill Points: 1 pt per kill (shown on end-game scoreboard)
• End-game scoreboard screenshot required — must show total kills and placement
• Submit results within 20 minutes of match end
• No pre-match communication with enemies
• Fair play policy applies — any exploit abuse = DQ`,
  },
  codm_mp: {
    label: 'CODM Multiplayer',
    emoji: '🎖️',
    description: 'CODM Multiplayer — score-based points tracking',
    kill_points: 1,
    placement_points: [10, 7, 5, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    game_mode: 'MP',
    games_per_session: 3,
    rules: `🎮 Call of Duty Mobile — Multiplayer Rules

• Format: ${3} games per session (Hardpoint/S&D/Domination)
• Mode scoring: Win = 10 pts · Top 3 = varies · Kill performance tracked
• Kill Points: 1 pt per kill (final scorecard)
• Scorecard screenshot required after each match
• Modes: Alternating between Hardpoint, S&D, and Domination
• No camping in non-objective areas for more than 30 seconds
• Toxicity and deliberate griefing = match forfeit`,
  },
};

export const EFOOTBALL_EASY_MODE = {
  rules: `🎮 eFootball Tournament Rules

• Match Format: Best of 1 (single match per round)
• Time Limit: Standard match settings
• Score Submission: Both players submit scoreline with screenshot proof
• Opponent must confirm result within 24 hours
• Disputes resolved by admin within 48 hours
• No custom formations from opponent — use default settings
• Lag/disconnect: Reconnect within 5 minutes or forfeit
• Fair play expected — toxicity = GamerCred penalty`,
};

export const STEPS = [
  { id: 'organizer', label: 'Organizer', icon: Building2 },
  { id: 'game', label: 'Game & Type', icon: Gamepad2 },
  { id: 'details', label: 'Details', icon: Info },
  { id: 'schedule', label: 'Schedule', icon: Calendar },
  { id: 'prize', label: 'Prize', icon: DollarSign },
  { id: 'review', label: 'Review', icon: CheckCircle },
];

