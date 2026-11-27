import { test, expect } from '@playwright/test';
import { mockSupabase, ADMIN, profileRow } from './fixtures/mockSupabase';

const TID = '33333333-3333-4333-8333-333333333333';
const t = { id: TID, name: 'Friday Night Cup', status: 'upcoming', format: 'single_elimination', entry_fee: 50, prize_pool: 100, max_players: 16, current_players: 3, game_id: 'g1', created_by: 'someone-else', date: new Date(Date.now() + 864e5).toISOString(), games: { id: 'g1', name: 'EA FC' } };

test('a platform admin who is not host/staff gets the admin controls in the organizer panel', async ({ page }) => {
  const admin = profileRow(ADMIN, 'ADMIN');
  await mockSupabase(page, {
    user: ADMIN,
    tables: { my_profile: [admin], profiles: [admin], tournaments: [t], tournament_participants: [], tournament_staff: [] },
  });
  await page.goto(`/tournaments/${TID}`);
  await page.getByRole('button', { name: /^manage$/i }).click();
  // Staff + Controls tabs only render when isAdmin reaches the panel (was always false: Supabase user.role is 'authenticated').
  await expect(page.getByRole('button', { name: /^staff/i })).toBeVisible();
  await expect(page.getByRole('button', { name: /^controls/i })).toBeVisible();
});
