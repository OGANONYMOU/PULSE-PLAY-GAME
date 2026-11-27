import { test, expect } from '@playwright/test';
import { mockSupabase, ADMIN, MEMBER, profileRow } from './fixtures/mockSupabase';

// Smoke for pieces that were split out of the big pages: if an import/export is wrong, these blow up.
const t = { id: '33333333-3333-4333-8333-333333333333', name: 'Friday Night Cup', status: 'upcoming', format: 'single_elimination', entry_fee: 50, prize_pool: 100, max_players: 16, current_players: 3, game_id: 'g1', created_by: 'x', created_at: new Date().toISOString(), updated_at: new Date().toISOString(), end_date: null, date: new Date(Date.now() + 864e5).toISOString(), games: { id: 'g1', name: 'EA FC' } };

test('admin tournaments: filter panel and detail sheet open', async ({ page }) => {
  const errs: string[] = [];
  page.on('pageerror', (e) => errs.push(e.message));
  const admin = profileRow(ADMIN, 'ADMIN');
  await mockSupabase(page, { user: ADMIN, tables: { my_profile: [admin], admin_profiles: [admin], tournaments: [t], games: [], tournament_participants: [], disputes: [], matches: [] } });
  await page.goto('/admin/tournaments');
  await page.getByRole('button', { name: /^filters/i }).click();
  await expect(page.getByRole('combobox').first()).toBeVisible();
  await page.getByText('Friday Night Cup').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(errs).toEqual([]);
});

test('game hub renders its header from the split-out module', async ({ page }) => {
  const errs: string[] = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await mockSupabase(page, { user: MEMBER, tables: { my_profile: [profileRow(MEMBER)], profiles: [profileRow(MEMBER)], games: [{ id: 'g1', name: 'EA FC', slug: 'ea-fc', category: 'Sports', icon: 'x', is_active: true }], tournaments: [t] } });
  await page.goto('/games/g1');
  await expect(page.getByRole('heading', { name: 'EA FC' }).first()).toBeVisible();
  expect(errs).toEqual([]);
});
