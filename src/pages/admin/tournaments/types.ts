
export type TournamentStatus = 'upcoming' | 'ongoing' | 'completed' | 'cancelled' | 'locked';
export type TournamentHealthStatus = 'healthy' | 'warning' | 'critical' | 'suspended';
export type FraudRiskLevel = 'none' | 'low' | 'medium' | 'high' | 'critical';
export type HealthIndicatorType = 'participation' | 'engagement' | 'disputes' | 'fraud' | 'timing';
export type HealthStatus = 'good' | 'warning' | 'critical';

export type HealthIndicator = {
  type: HealthIndicatorType;
  status: HealthStatus;
  message: string;
  value: number;
};

export type TournamentDispute = {
  id: string;
  tournament_id: string;
  match_id?: string;
  type: 'match_result' | 'cheating' | 'no_show' | 'rule_violation' | 'other';
  status: 'open' | 'under_review' | 'resolved' | 'rejected';
  priority: 'low' | 'medium' | 'high' | 'urgent';
  title: string;
  description: string;
  reported_by: string;
  reported_by_username?: string;
  against_user_id?: string;
  against_username?: string;
  evidence: string[];
  resolution?: string;
  resolved_by?: string;
  created_at: string;
  resolved_at?: string;
};

export type TournamentHealth = {
  tournament_id: string;
  status: TournamentHealthStatus;
  participant_fill_rate: number;
  check_in_rate: number;
  dispute_count: number;
  pending_reports: number;
  fraud_risk: FraudRiskLevel;
  last_assessed: string;
  indicators: HealthIndicator[];
};

export type Tournament = {
  id: string;
  name: string;
  description: string | null;
  status: TournamentStatus;
  date: string;
  end_date: string | null;
  prize_pool: string;
  max_players: number;
  current_players: number;
  duration: string;
  winner: string | null;
  rules: string | null;
  entry_fee: string | null;
  format: string;
  region: string | null;
  is_featured: boolean;
  requires_verification: boolean;
  min_rank_required: number | null;
  created_at: string;
  updated_at: string;
  created_by: string;
  organizer_id: string | null;
  game_id: string;
  // Joined fields
  games: { id: string; name: string; icon: string; slug: string } | null;
  profiles: { username: string; avatar_url: string | null } | null;
  organizers: { name: string; verified_status: 'unverified' | 'pending' | 'verified' | 'featured' } | null;
};

export type Game = { id: string; name: string; icon: string; slug: string; category: string };

export type Participant = {
  id: string;
  user_id: string;
  tournament_id: string;
  status: 'registered' | 'checked_in' | 'eliminated' | 'winner' | 'withdrawn' | 'disqualified';
  checked_in: boolean;
  checked_in_at: string | null;
  seed: number | null;
  joined_at: string;
  profiles: { username: string; avatar_url: string | null; gamercred: number } | null;
};

export type TournamentMatch = {
  id: string;
  tournament_id: string;
  round: number;
  match_number: number;
  player1_id: string | null;
  player2_id: string | null;
  winner_id: string | null;
  status: 'pending' | 'in_progress' | 'completed' | 'disputed';
  scheduled_time: string | null;
  completed_at: string | null;
  score: string | null;
};

export type ExtendedTournamentDispute = TournamentDispute & {
  tournament_name?: string;
  match_details?: {
    round: number;
    match_number: number;
    player1_name: string;
    player2_name: string;
  };
};

export type TournamentFilters = {
  status: 'all' | TournamentStatus;
  game: string;
  organizer: string;
  region: string;
  healthStatus: 'all' | TournamentHealthStatus;
  fraudRisk: 'all' | FraudRiskLevel;
  dateRange: 'all' | 'today' | 'week' | 'month' | 'upcoming';
  hasDisputes: boolean | null;
  featuredOnly: boolean;
  sortBy: 'date_desc' | 'date_asc' | 'prize_high' | 'prize_low' | 'players_high' | 'created_desc';
};

// ═══════════════════════════════════════════════════════════════════════════════
// HEALTH CALCULATION UTILITIES
// ═══════════════════════════════════════════════════════════════════════════════

