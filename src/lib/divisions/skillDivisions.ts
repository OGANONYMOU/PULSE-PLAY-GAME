// ═══════════════════════════════════════════════════════════════════════════════
// PulsePlay — Skill Divisions, Anti-Smurfing Heuristics & Level 2 Game Connectors
// Inspired by GamerCraft's GID/Divisions & Challengermode's 3-Level Game API.
// ═══════════════════════════════════════════════════════════════════════════════

export type SkillDivision = 'bronze' | 'silver' | 'gold' | 'platinum' | 'pro';

export type SupportedGameSlug =
  | 'efootball'
  | 'fc_mobile'
  | 'codm'
  | 'pubg'
  | 'free_fire'
  | 'valorant'
  | 'brawl_stars';

export interface DivisionMeta {
  division: SkillDivision;
  label: string;
  minRating: number;
  colorClass: string;
}

export const DIVISION_TIERS: DivisionMeta[] = [
  { division: 'bronze',   label: 'Bronze',   minRating: 0,    colorClass: 'text-amber-600 border-amber-600/40 bg-amber-600/15' },
  { division: 'silver',   label: 'Silver',   minRating: 1100, colorClass: 'text-slate-300 border-slate-400/40 bg-slate-400/15' },
  { division: 'gold',     label: 'Gold',     minRating: 1300, colorClass: 'text-yellow-300 border-yellow-400/40 bg-yellow-400/15' },
  { division: 'platinum', label: 'Platinum', minRating: 1550, colorClass: 'text-cyan-300 border-cyan-400/40 bg-cyan-400/15' },
  { division: 'pro',      label: 'Pro',      minRating: 1800, colorClass: 'text-purple-300 border-purple-400/40 bg-purple-400/15' },
];

export function ratingToDivision(rating: number): SkillDivision {
  if (rating >= 1800) return 'pro';
  if (rating >= 1550) return 'platinum';
  if (rating >= 1300) return 'gold';
  if (rating >= 1100) return 'silver';
  return 'bronze';
}

export function getDivisionMeta(division: SkillDivision): DivisionMeta {
  return DIVISION_TIERS.find((t) => t.division === division) ?? DIVISION_TIERS[0];
}

/** Standard ELO rating update with higher K-factor for placement matches (< 10 games). */
export function calculateNextRating(
  playerRating: number,
  opponentRating: number,
  outcome: 'win' | 'loss' | 'draw',
  matchesCounted: number
): number {
  const k = matchesCounted < 10 ? 40 : 24;
  const expected = 1 / (1 + Math.pow(10, (opponentRating - playerRating) / 400));
  const score = outcome === 'win' ? 1 : outcome === 'draw' ? 0.5 : 0;
  return Math.max(100, Math.min(5000, Math.round(playerRating + k * (score - expected))));
}

export interface SmurfRiskInput {
  matchesCounted: number;
  winRate: number; // 0..1
  averageScoreMargin: number;
  hasVerifiedGid: boolean;
}

export interface SmurfRiskAssessment {
  riskLevel: 'low' | 'medium' | 'high';
  reasons: string[];
}

/** Flags potential smurfs in Bronze/Silver divisions for referee review. */
export function detectSmurfRisk(input: SmurfRiskInput): SmurfRiskAssessment {
  const reasons: string[] = [];

  if (!input.hasVerifiedGid && input.matchesCounted >= 3) {
    reasons.push('Unverified in-game UID with active competitive history');
  }
  if (input.matchesCounted >= 5 && input.matchesCounted <= 15 && input.winRate >= 0.9) {
    reasons.push(`Abnormal early win rate (${Math.round(input.winRate * 100)}% over ${input.matchesCounted} matches)`);
  }
  if (input.matchesCounted >= 4 && input.averageScoreMargin >= 4.5) {
    reasons.push(`Extreme average score margin (+${input.averageScoreMargin.toFixed(1)})`);
  }

  const riskLevel =
    reasons.length >= 2 ? 'high' : reasons.length === 1 ? 'medium' : 'low';

  return { riskLevel, reasons };
}

// ── Level 2 Game Integration Connector Contract (Async Ladders / Auto-Sync) ───
export interface ExternalMatchStat {
  externalMatchId: string;
  playedAt: string;
  placement?: number;
  kills?: number;
  score?: string;
  won: boolean;
}

export interface GameIntegrationConnector {
  gameSlug: SupportedGameSlug;
  integrationLevel: 1 | 2 | 3;
  providerName: string;
  validateUidFormat: (uid: string) => boolean;
  fetchRecentMatches?: (uid: string, sinceIso: string) => Promise<ExternalMatchStat[]>;
}

export const GAME_CONNECTORS: Record<SupportedGameSlug, GameIntegrationConnector> = {
  efootball:   { gameSlug: 'efootball',   integrationLevel: 1, providerName: 'OCR + Manual Proof', validateUidFormat: (u) => /^[A-Z0-9-]{4,32}$/i.test(u.trim()) },
  fc_mobile:   { gameSlug: 'fc_mobile',   integrationLevel: 1, providerName: 'OCR + Manual Proof', validateUidFormat: (u) => u.trim().length >= 3 && u.trim().length <= 32 },
  codm:        { gameSlug: 'codm',        integrationLevel: 1, providerName: 'OCR + Manual Proof', validateUidFormat: (u) => /^[A-Z0-9_-]{3,32}$/i.test(u.trim()) },
  pubg:        { gameSlug: 'pubg',        integrationLevel: 2, providerName: 'PUBG API / OCR',     validateUidFormat: (u) => /^\d{6,14}$/.test(u.trim()) },
  free_fire:   { gameSlug: 'free_fire',   integrationLevel: 1, providerName: 'OCR + Manual Proof', validateUidFormat: (u) => /^\d{6,14}$/.test(u.trim()) },
  valorant:    { gameSlug: 'valorant',    integrationLevel: 2, providerName: 'Riot Games API',     validateUidFormat: (u) => /^[^#]{2,24}#[A-Z0-9]{2,8}$/i.test(u.trim()) },
  brawl_stars: { gameSlug: 'brawl_stars', integrationLevel: 2, providerName: 'Supercell API',      validateUidFormat: (u) => /^#?[0289PYLQGRJCUV]{5,12}$/i.test(u.trim()) },
};
