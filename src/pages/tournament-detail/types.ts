
// ── Types ──────────────────────────────────────────────────────────────────
export type TournamentFull = {
  id: string; name: string; status: string; date: string; end_date: string | null;
  prize_pool: string; prize_amount: number; entry_fee: number; currency: string;
  max_players: number; current_players: number; duration: string;
  winner: string | null; runner_up: string | null;
  bracket_generated: boolean; total_rounds: number | null; current_round: number;
  easy_mode: boolean; format: string; rules: string | null; is_public: boolean;
  description: string | null; banner_url: string | null;
  check_in_open: string | null; check_in_close: string | null;
  registration_closes: string | null; created_by: string | null;
  games: { id: string; name: string; icon: string; logo_url: string | null } | null;
};

export type Participant = {
  id: string; user_id: string; status: string; seed: number | null;
  in_game_username: string | null; joined_at: string;
  profiles: { username: string; avatar_url: string | null } | null;
};

export type Round = {
  id: string; round_number: number; round_name: string;
  total_matches: number; completed_matches: number; status: string;
};

export type Match = {
  id: string; round: number; round_id: string; status: string;
  player1_id: string | null; player2_id: string | null;
  player1_score: number | null; player2_score: number | null;
  winner_id: string | null; is_bye: boolean; match_number: number | null;
  next_match_id: string | null; next_match_slot: number | null;
  player1: { username: string; avatar_url: string | null } | null;
  player2: { username: string; avatar_url: string | null } | null;
  winner: { username: string } | null;
};

export type TournPost = {
  id: string; type: string; content: string; created_at: string;
  match_id: string | null;
  profiles: { username: string; avatar_url: string | null } | null;
};

export type Fixture = {
  id: string;
  round: number;
  match_number: number;
  home_participant_id: string;
  away_participant_id: string;
  home_score: number | null;
  away_score: number | null;
  winner_id: string | null;
  status: 'scheduled' | 'in_progress' | 'completed' | 'cancelled';
  scheduled_at: string;
  is_walkover: boolean;
  home_participant: { username: string; avatar_url: string | null } | null;
  away_participant: { username: string; avatar_url: string | null } | null;
};

export type Standing = {
  participant_id: string;
  username: string;
  avatar_url: string | null;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goals_for: number;
  goals_against: number;
  goal_difference: number;
  points: number;
  form: string[];
};

export type BRStanding = {
  participant_id: string;
  username: string;
  avatar_url: string | null;
  matches_played: number;
  total_kills: number;
  placement_points: number;
  total_points: number;
  chicken_dinners: number;
  avg_placement: number;
};

// ── Avatar helper ──────────────────────────────────────────────────────────
