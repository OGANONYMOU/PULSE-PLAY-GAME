// ═══════════════════════════════════════════════════════════════════════════════
// PulsePlay — Pre-Launch Tournament Problem Scanner & Custom Reg Validator
// Inspired by Total Showdown's useProblemScan & Toornament's Custom Forms.
// ═══════════════════════════════════════════════════════════════════════════════

export interface RegistrationQuestion {
  id: string;
  label: string;
  type: 'text' | 'select' | 'uid';
  required: boolean;
  placeholder?: string;
  options?: string[];
}

export interface TournamentScanInput {
  name: string;
  status: string;
  date: string;
  rules: string | null;
  max_players: number;
  current_players: number;
  entry_fee: number;
  prize_amount: number;
  bracket_generated: boolean;
  check_in_open?: string | null;
  check_in_close?: string | null;
  registration_closes?: string | null;
  is_staff_tournament?: boolean;
}

export interface ScanIssue {
  code: string;
  severity: 'error' | 'warning';
  message: string;
  fixHint: string;
}

export interface TournamentScanReport {
  readyToLaunch: boolean;
  readinessScore: number; // 0-100
  issues: ScanIssue[];
}

/**
 * Automated pre-launch health check for tournament hosts.
 * Catches misconfigured check-in windows, missing rules, unseeded brackets,
 * and prize-vs-entry-fee violations before players hit friction.
 */
export function scanTournamentProblems(
  t: TournamentScanInput,
  now: Date = new Date()
): TournamentScanReport {
  const issues: ScanIssue[] = [];

  if (!t.name || t.name.trim().length < 4) {
    issues.push({
      code: 'SHORT_NAME',
      severity: 'error',
      message: 'Tournament title is too short.',
      fixHint: 'Use a clear title (at least 4 characters) including game and format.',
    });
  }

  if (!t.rules || t.rules.trim().length < 20) {
    issues.push({
      code: 'MISSING_RULES',
      severity: 'warning',
      message: 'Tournament rules are missing or very brief.',
      fixHint: 'Add proof submission deadlines, disconnect rules, and tiebreaker policy to reduce disputes.',
    });
  }

  const kickoff = new Date(t.date);
  if (t.status === 'upcoming' && !Number.isNaN(kickoff.getTime()) && kickoff < now) {
    issues.push({
      code: 'KICKOFF_IN_PAST',
      severity: 'error',
      message: 'Kickoff date is in the past while tournament is still marked upcoming.',
      fixHint: 'Update the start date or transition the tournament to ongoing.',
    });
  }

  if (t.check_in_open && t.check_in_close) {
    const open = new Date(t.check_in_open);
    const close = new Date(t.check_in_close);
    if (close <= open) {
      issues.push({
        code: 'CHECKIN_INVERTED',
        severity: 'error',
        message: 'Check-in close time is earlier than or equal to check-in open time.',
        fixHint: 'Set check-in close to at least 15 minutes after check-in opens.',
      });
    }
    if (!Number.isNaN(kickoff.getTime()) && close > kickoff) {
      issues.push({
        code: 'CHECKIN_AFTER_KICKOFF',
        severity: 'warning',
        message: 'Check-in closes after tournament kickoff.',
        fixHint: 'Close check-in 10–15 minutes before kickoff so brackets can be seeded cleanly.',
      });
    }
  }

  if (!t.is_staff_tournament && t.prize_amount > 0 && t.prize_amount > t.entry_fee * t.max_players) {
    issues.push({
      code: 'PRIZE_EXCEEDS_FEES',
      severity: 'error',
      message: 'Prize pool exceeds maximum collectable entry fees for a community tournament.',
      fixHint: `Reduce prize pool to ≤ ${(t.entry_fee * t.max_players).toLocaleString()} PP or increase entry fee/max players.`,
    });
  }

  if (t.status === 'upcoming' && t.current_players >= 2 && !t.bracket_generated) {
    issues.push({
      code: 'BRACKET_UNSEEDED',
      severity: 'warning',
      message: `${t.current_players} players registered, but bracket has not been generated yet.`,
      fixHint: 'Generate brackets once check-in closes.',
    });
  }

  if (t.current_players < 2 && t.status === 'upcoming') {
    issues.push({
      code: 'LOW_SIGNUPS',
      severity: 'warning',
      message: 'Fewer than 2 players registered so far.',
      fixHint: 'Share the tournament link or squad invite link on WhatsApp to fill slots.',
    });
  }

  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const warningCount = issues.filter((i) => i.severity === 'warning').length;
  const readinessScore = Math.max(0, 100 - errorCount * 30 - warningCount * 10);

  return {
    readyToLaunch: errorCount === 0,
    readinessScore,
    issues,
  };
}

/** Validates player answers against custom tournament registration questions. */
export function validateRegistrationAnswers(
  questions: RegistrationQuestion[],
  answers: Record<string, string>
): { valid: boolean; errors: Record<string, string> } {
  const errors: Record<string, string> = {};

  for (const q of questions) {
    const val = (answers[q.id] ?? '').trim();
    if (q.required && val.length === 0) {
      errors[q.id] = `${q.label} is required`;
      continue;
    }
    if (val.length > 0 && q.type === 'uid' && val.length < 3) {
      errors[q.id] = `${q.label} must be at least 3 characters`;
    }
    if (val.length > 0 && q.type === 'select' && q.options && !q.options.includes(val)) {
      errors[q.id] = `Select a valid option for ${q.label}`;
    }
  }

  return { valid: Object.keys(errors).length === 0, errors };
}
