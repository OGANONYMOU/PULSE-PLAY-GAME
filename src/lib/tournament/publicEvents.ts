type PublicTournament = { name: string; status: string };
type ScheduledTournament = PublicTournament & { date: string; end_date?: string | null };

export function isPublicTournament(event: PublicTournament): boolean {
  return event.status !== 'cancelled' && !/\b(?:qa|test)\b/i.test(event.name);
}

export function isCurrentTournament(event: ScheduledTournament): boolean {
  const now = Date.now();
  const startsAt = Date.parse(event.date);
  if (!Number.isFinite(startsAt) || (event.end_date && Date.parse(event.end_date) <= now)) return false;
  return event.status === 'upcoming' ? startsAt > now : event.status === 'ongoing' && startsAt <= now;
}
