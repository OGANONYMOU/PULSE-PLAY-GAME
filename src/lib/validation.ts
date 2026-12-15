import { z } from 'zod';

// Client-side checks for fast feedback only; the database/RPCs stay authoritative.
const present = (msg: string) => z.string().refine((v) => v.trim().length > 0, msg);

export const emailSchema = z.string().trim().min(1, 'Email is required.')
  .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Please enter a valid email address.');
export const passwordSchema = z.string().min(1, 'Password is required.').min(8, 'Minimum 8 characters.');
export const usernameSchema = present('Username is required.')
  .regex(/^[a-zA-Z0-9_]{3,20}$/, '3–20 chars, letters/numbers/underscore only.');

export const registerSchema = z.object({
  first_name: present('First name is required.'),
  username: usernameSchema,
  email: emailSchema,
  password: passwordSchema,
  confirm_password: z.string(),
  terms: z.boolean().refine((v) => v, 'You must accept the Terms and Privacy Policy to continue.'),
}).refine((d) => d.password === d.confirm_password, { path: ['confirm_password'], message: 'Passwords do not match.' });

const count = (min: number, msg: string) => z.number({ error: 'Enter a valid number.' }).min(min, msg);
export const tournamentNumbers = z.object({
  entry_fee: count(0, 'Entry fee cannot be negative.'),
  prize_amount: count(0, 'Prize pool cannot be negative.'),
  max_players: count(2, 'At least 2 players are required.'),
});
export const tournamentSteps = [
  z.object({ organizer_id: z.string().min(1, 'Select an organizer') }),
  z.object({ game_id: z.string().min(1, 'Select a game'), tournament_type: z.string().min(1, 'Select a tournament format') }),
  z.object({ name: present('Tournament name is required') }),
  z.object({ date: z.string().min(1, 'Tournament start date is required') }),
];

/** First message per field, keyed by the field name. */
export function fieldErrors(schema: z.ZodType, data: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  const r = schema.safeParse(data);
  if (!r.success) for (const i of r.error.issues) { const k = String(i.path[0] ?? '_'); if (!(k in out)) out[k] = i.message; }
  return out;
}

/** First message overall, or null when valid. */
export function firstError(schema: z.ZodType, data: unknown): string | null {
  const r = schema.safeParse(data);
  return r.success ? null : r.error.issues[0].message;
}
