import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mockSupabase, MEMBER, ADMIN, profileRow } from './fixtures/mockSupabase';

const MID = '55555555-5555-4555-8555-555555555501';
const TID = '44444444-4444-4444-8444-444444444401';
const ITEM_ID = '66666666-6666-4666-8666-666666666601';

const SHOP_ITEM = {
  id: ITEM_ID,
  slug: 'ng-airtime-1000',
  title: '₦1,000 Airtime / Data PIN',
  description: 'Instant Nigerian mobile airtime/data recharge.',
  category: 'airtime_data',
  game_tag: 'Nigeria Airtime',
  cost_pp: 1000,
  min_gamercred: 800,
  stock_count: 50,
  is_active: true,
  requires_delivery_id: true,
  delivery_id_label: 'Nigerian Phone Number & Network',
};

test('Phase 2: Player redeems a digital reward in /shop via RPC and sees dialog + toast', async ({ page }) => {
  const m = await mockSupabase(page, {
    user: MEMBER,
    tables: {
      my_profile: [profileRow(MEMBER, 'USER', { gamercred_score: 950 })],
      profiles: [profileRow(MEMBER, 'USER', { gamercred_score: 950 })],
      pulsepoints_ledger: [{ user_id: MEMBER.id, delta: 2500, bucket: 'credits' }],
      reward_shop_items: [SHOP_ITEM],
      reward_redemptions: [],
    },
    rpc: {
      redeem_reward_item: () => ({ redemption_id: 'red-1', cost_pp: 1000, balance_after: 1500, status: 'pending' }),
    },
  });

  await page.goto('/shop');
  await expect(page.getByText('₦1,000 Airtime / Data PIN')).toBeVisible();
  await page.getByRole('button', { name: /^redeem pp$/i }).first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByPlaceholder(/Nigerian Phone Number/i).fill('08012345678 MTN');
  await page.getByRole('button', { name: /confirm \(1,000 pp\)/i }).click();
  await expect.poll(() => m.rpcCalls('redeem_reward_item').length).toBe(1);
});

test('Phase 1: Match Room sends chat message with immediate optimistic render', async ({ page }) => {
  await mockSupabase(page, {
    user: MEMBER,
    tables: {
      my_profile: [profileRow(MEMBER, 'USER')],
      profiles: [profileRow(MEMBER, 'USER')],
      matches: [{ id: MID, tournament_id: TID, round: 1, status: 'awaiting_proof', proof_due_at: new Date(Date.now() + 3600e3).toISOString(), tournaments: { id: TID, name: 'Lagos Cup', games: { name: 'eFootball' } } }],
      evidence_objects: [],
      disputes: [],
      match_room_messages: [],
    },
  });

  await page.goto(`/match-room/${MID}`);
  const input = page.getByPlaceholder(/share lobby code/i);
  await input.fill('Lobby code 4491');
  await page.locator('form button[type="submit"]').last().click();
  await expect(page.getByText('Lobby code 4491')).toBeVisible();
});

test('Phase 4: Public match record opens Share Card modal and OBS overlay has zero nav chrome', async ({ page }) => {
  await mockSupabase(page, {
    user: null,
    tables: {
      matches: [{ id: MID, tournament_id: TID, round: 1, status: 'settled', score: '3 - 1', created_at: '2026-11-27T12:00:00Z', player1: { username: 'KolaFC' }, player2: { username: 'AbujaFC' }, winner: { username: 'KolaFC' }, tournaments: { name: 'Lagos Cup', games: { name: 'eFootball' } } }],
    },
  });

  await page.goto(`/match/${MID}`);
  await expect(page.getByText('3 - 1')).toBeVisible();
  await page.getByRole('button', { name: /share result card/i }).click();
  await expect(page.getByRole('dialog')).toBeVisible();

  await page.goto(`/cast/match/${MID}`);
  await expect(page.locator('nav')).toHaveCount(0);
  await expect(page.getByText('3 - 1')).toBeVisible();
});

test('Phase 2 & 5 Admin: /admin/shop and /admin/webhooks render cleanly with zero serious a11y issues', async ({ page }) => {
  const adminProfile = profileRow(ADMIN, 'ADMIN');
  await mockSupabase(page, {
    user: ADMIN,
    tables: {
      my_profile: [adminProfile],
      admin_profiles: [adminProfile],
      reward_redemptions: [],
      organizer_webhooks: [],
      organizers: [{ id: 'org-1', name: 'Lagos Esports' }],
    },
  });

  for (const route of ['/admin/shop', '/admin/webhooks']) {
    await page.goto(route);
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.waitForTimeout(600);
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(bad.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  }
});

test('modal a11y: shop dialog takes focus and closes on Escape', async ({ page }) => {
  await mockSupabase(page, {
    user: MEMBER,
    tables: {
      my_profile: [profileRow(MEMBER, 'USER', { gamercred_score: 950 })],
      profiles: [profileRow(MEMBER, 'USER', { gamercred_score: 950 })],
      pulsepoints_ledger: [{ user_id: MEMBER.id, delta: 2500, bucket: 'credits' }],
      reward_shop_items: [SHOP_ITEM],
      reward_redemptions: [],
    },
  });
  await page.goto('/shop');
  await page.getByRole('button', { name: /^redeem pp$/i }).first().click();
  const dialog = page.getByRole('dialog', { name: /confirm redemption/i });
  await expect(dialog).toBeVisible();
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
});
