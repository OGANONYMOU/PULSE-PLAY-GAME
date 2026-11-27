import { describe, it, expect } from 'vitest';
import {
  scanTournamentProblems,
  validateRegistrationAnswers,
  type RegistrationQuestion,
} from './problemScanner';

const NOW = new Date('2026-11-27T12:00:00Z');

describe('scanTournamentProblems', () => {
  it('scores a healthy upcoming tournament as ready to launch', () => {
    const report = scanTournamentProblems(
      {
        name: 'Lagos eFootball Weekly Cup',
        status: 'upcoming',
        date: '2026-11-28T18:00:00Z',
        rules: 'Best of 1. Screenshot required within 20 minutes of full time. No lag switching.',
        max_players: 16,
        current_players: 8,
        entry_fee: 100,
        prize_amount: 1000,
        bracket_generated: true,
        check_in_open: '2026-11-28T17:00:00Z',
        check_in_close: '2026-11-28T17:45:00Z',
      },
      NOW
    );
    expect(report.readyToLaunch).toBe(true);
    expect(report.readinessScore).toBe(100);
    expect(report.issues).toHaveLength(0);
  });

  it('flags inverted check-in windows, past kickoff, and prize exceeding fees as errors', () => {
    const report = scanTournamentProblems(
      {
        name: 'Cup',
        status: 'upcoming',
        date: '2026-11-26T18:00:00Z',
        rules: '',
        max_players: 8,
        current_players: 0,
        entry_fee: 50,
        prize_amount: 5000,
        bracket_generated: false,
        check_in_open: '2026-11-26T17:30:00Z',
        check_in_close: '2026-11-26T17:00:00Z',
      },
      NOW
    );
    expect(report.readyToLaunch).toBe(false);
    const codes = report.issues.map((i) => i.code);
    expect(codes).toContain('SHORT_NAME');
    expect(codes).toContain('KICKOFF_IN_PAST');
    expect(codes).toContain('CHECKIN_INVERTED');
    expect(codes).toContain('PRIZE_EXCEEDS_FEES');
    expect(codes).toContain('MISSING_RULES');
  });
});

describe('validateRegistrationAnswers', () => {
  const questions: RegistrationQuestion[] = [
    { id: 'uid', label: 'PUBG Character ID', type: 'uid', required: true },
    { id: 'region', label: 'Server Region', type: 'select', required: true, options: ['Africa', 'Europe', 'Middle East'] },
    { id: 'tag', label: 'Clan Tag', type: 'text', required: false },
  ];

  it('passes valid required answers', () => {
    const res = validateRegistrationAnswers(questions, { uid: '51928374', region: 'Africa' });
    expect(res.valid).toBe(true);
  });

  it('rejects missing required fields and invalid select options', () => {
    const res = validateRegistrationAnswers(questions, { uid: '12', region: 'Mars' });
    expect(res.valid).toBe(false);
    expect(res.errors.uid).toBeDefined();
    expect(res.errors.region).toBeDefined();
  });
});
