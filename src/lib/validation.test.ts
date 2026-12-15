import { describe, it, expect } from 'vitest';
import { emailSchema, passwordSchema, registerSchema, tournamentNumbers, tournamentSteps, fieldErrors, firstError } from './validation';

const ok = { first_name: 'Ada', username: 'ada_1', email: 'ada@x.io', password: 'longenough', confirm_password: 'longenough', terms: true };

describe('validation', () => {
  it('accepts a valid registration', () => expect(fieldErrors(registerSchema, ok)).toEqual({}));
  it('reports every bad field with the original messages', () => {
    const e = fieldErrors(registerSchema, { first_name: ' ', username: 'a b', email: 'nope', password: 'short', confirm_password: 'x', terms: false });
    expect(e).toEqual({
      first_name: 'First name is required.', username: '3–20 chars, letters/numbers/underscore only.',
      email: 'Please enter a valid email address.', password: 'Minimum 8 characters.',
      confirm_password: 'Passwords do not match.', terms: 'You must accept the Terms and Privacy Policy to continue.',
    });
  });
  it('flags a whitespace-only username as required, not as a format error', () =>
    expect(fieldErrors(registerSchema, { ...ok, username: '   ' }).username).toBe('Username is required.'));
  it('still reports a mismatch when the password is also too short', () =>
    expect(fieldErrors(registerSchema, { ...ok, password: 'short', confirm_password: 'other' })).toMatchObject({ password: 'Minimum 8 characters.', confirm_password: 'Passwords do not match.' }));
  it('trims email before checking', () => expect(emailSchema.safeParse('  a@b.co ').success).toBe(true));
  it('enforces the 8-char password floor', () => { expect(passwordSchema.safeParse('1234567').success).toBe(false); expect(passwordSchema.safeParse('12345678').success).toBe(true); });
  it('rejects negative money, tiny brackets and NaN', () => {
    expect(firstError(tournamentNumbers, { entry_fee: -1, prize_amount: 0, max_players: 8 })).toBe('Entry fee cannot be negative.');
    expect(firstError(tournamentNumbers, { entry_fee: 0, prize_amount: -5, max_players: 8 })).toBe('Prize pool cannot be negative.');
    expect(firstError(tournamentNumbers, { entry_fee: 0, prize_amount: 0, max_players: 1 })).toBe('At least 2 players are required.');
    expect(firstError(tournamentNumbers, { entry_fee: NaN, prize_amount: 0, max_players: 8 })).toBe('Enter a valid number.');
    expect(firstError(tournamentNumbers, { entry_fee: 0, prize_amount: 0, max_players: 16 })).toBeNull();
  });
  it('keeps the per-step tournament messages', () => {
    expect(firstError(tournamentSteps[0], { organizer_id: '' })).toBe('Select an organizer');
    expect(firstError(tournamentSteps[1], { game_id: 'g', tournament_type: '' })).toBe('Select a tournament format');
    expect(firstError(tournamentSteps[2], { name: '  ' })).toBe('Tournament name is required');
    expect(firstError(tournamentSteps[3], { date: '' })).toBe('Tournament start date is required');
  });
});
