import { describe, it, expect } from 'vitest';
import {
  ratingToDivision,
  calculateNextRating,
  detectSmurfRisk,
  GAME_CONNECTORS,
} from './skillDivisions';

describe('skillDivisions', () => {
  it('maps ratings to the correct division tier', () => {
    expect(ratingToDivision(950)).toBe('bronze');
    expect(ratingToDivision(1150)).toBe('silver');
    expect(ratingToDivision(1350)).toBe('gold');
    expect(ratingToDivision(1600)).toBe('platinum');
    expect(ratingToDivision(1950)).toBe('pro');
  });

  it('computes ELO rating updates with placement K-factor', () => {
    const placementWin = calculateNextRating(1000, 1000, 'win', 2);
    const seasonedWin = calculateNextRating(1000, 1000, 'win', 25);
    expect(placementWin).toBe(1020); // K=40 * 0.5
    expect(seasonedWin).toBe(1012);  // K=24 * 0.5
  });

  it('flags high smurf risk for unverified accounts with extreme win rate & margin', () => {
    const risk = detectSmurfRisk({
      matchesCounted: 8,
      winRate: 1.0,
      averageScoreMargin: 5.5,
      hasVerifiedGid: false,
    });
    expect(risk.riskLevel).toBe('high');
    expect(risk.reasons.length).toBeGreaterThanOrEqual(2);
  });

  it('validates game-specific UID formats via Level 2 connector definitions', () => {
    expect(GAME_CONNECTORS.pubg.validateUidFormat('5192837401')).toBe(true);
    expect(GAME_CONNECTORS.pubg.validateUidFormat('bad-uid')).toBe(false);
    expect(GAME_CONNECTORS.valorant.validateUidFormat('Player#NG1')).toBe(true);
    expect(GAME_CONNECTORS.brawl_stars.validateUidFormat('#2PP8Q9')).toBe(true);
  });
});
