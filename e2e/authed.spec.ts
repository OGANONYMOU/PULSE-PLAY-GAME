import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mockSupabase, MEMBER, ADMIN, profileRow, type MockOptions } from './fixtures/mockSupabase';

const TID = '33333333-3333-4333-8333-333333333333';
const t = { id: TID, name: 'Friday Night Cup', status: 'upcoming', format: 'single_elimination', entry_fee: 50, prize_pool: 100, max_players: 16, current_players: 3, game_id: 'g1', created_by: 'x', date: new Date(Date.now() + 864e5).toISOString(), games: { id: 'g1', name: 'EA FC' } };
const member = { user: MEMBER, tables: { my_profile: [profileRow(MEMBER)], profiles: [profileRow(MEMBER)], wallets: [{ user_id: MEMBER.id, balance: 120 }], tournaments: [t] } };

test('signed-in navbar exposes an account menu with sign-out that ends the session', async ({ page }) => {
  const m = await mockSupabase(page, member);
  await page.goto('/');
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: /sign out|log out/i }).click();
  await expect.poll(() => m.calls.some((c) => c.kind === 'auth' && /logout/.test(c.table))).toBe(true);
});

test('mobile menu opens, lists primary links and closes', async ({ page }) => {
  await mockSupabase(page, { user: null });
  await page.setViewportSize({ width: 375, height: 700 });
  await page.goto('/');
  const toggle = page.getByRole('button', { name: /toggle menu/i });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('link', { name: /tournaments/i }).first()).toBeVisible();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
});

test('withdrawing goes through the withdraw_from_tournament RPC and reports the refund', async ({ page }) => {
  const m = await mockSupabase(page, {
    ...member,
    tables: { ...member.tables, tournament_participants: [{ id: 'p1', tournament_id: TID, user_id: MEMBER.id, status: 'joined', profiles: { username: 'member' } }] },
    rpc: { withdraw_from_tournament: () => ({ refunded: 50, walkovers_awarded: 0, bracket_generated: false }) },
  });
  await page.goto(`/tournaments/${TID}`);
  await page.getByRole('button', { name: /^withdraw$/i }).click();
  await page.getByRole('button', { name: /withdraw|confirm/i }).last().click();
  await expect.poll(() => m.rpcCalls('withdraw_from_tournament').length).toBe(1);
  await expect(page.getByText(/50 PP refunded/i).first()).toBeVisible();
});

test.describe('a11y (signed in)', () => {
  const admin = profileRow(ADMIN, 'ADMIN');
  const pages: Array<[string, MockOptions]> = [
    ['/wallet', member], ['/profile', member], [`/tournaments/${TID}`, member],
    ['/admin', { user: ADMIN, tables: { my_profile: [admin], admin_profiles: [admin] } }],
    ['/admin/users', { user: ADMIN, tables: { my_profile: [admin], admin_profiles: [admin, profileRow(MEMBER)] } }],
  ];
  for (const [path, opts] of pages) {
    test(`${path}`, async ({ page }) => {
      await mockSupabase(page, opts);
      await page.goto(path);
      await page.waitForLoadState('networkidle').catch(() => {});
      await page.waitForTimeout(600);
      const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
      const summary = bad.map((v) => `${v.id} (${v.impact}) ×${v.nodes.length}: ${v.help}\n   e.g. ${v.nodes[0]?.target.join(' ')} :: ${v.nodes[0]?.html.slice(0, 200)}`);
      expect(summary, `\n${summary.join('\n')}`).toEqual([]);
    });
  }
});
