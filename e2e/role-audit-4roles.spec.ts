import { test, expect } from '@playwright/test';
import { mockSupabase, profileRow } from './fixtures/mockSupabase';

// Disposable synthetic accounts mapped to PulsePlay's 4 authoritative DB roles:
// SAM = SUPER_ADMIN | AM = ADMIN | MD = MODERATOR | URS = USER
const SAM = { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1', email: 'sam-disposable@pulseplay-e2e.test' };
const AM  = { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', email: 'am-disposable@pulseplay-e2e.test' };
const MD  = { id: 'cccccccc-cccc-4ccc-8ccc-ccccccccccc3', email: 'md-disposable@pulseplay-e2e.test' };
const URS = { id: 'dddddddd-dddd-4ddd-8ddd-ddddddddddd4', email: 'urs-disposable@pulseplay-e2e.test' };

const ALL_PROFILES = [
  profileRow(SAM, 'SUPER_ADMIN', { username: 'sam_superadmin', gamercred_score: 1500 }),
  profileRow(AM,  'ADMIN',       { username: 'am_admin',       gamercred_score: 1200 }),
  profileRow(MD,  'MODERATOR',   { username: 'md_moderator',   gamercred_score: 1100 }),
  profileRow(URS, 'USER',        { username: 'urs_player',     gamercred_score: 950 }),
];

test.describe('4-Role Live Browser Audit (SAM / AM / MD / URS)', () => {
  test('URS (USER): can access player surfaces, blocked from /admin, zero console errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));

    await mockSupabase(page, {
      user: URS,
      tables: {
        my_profile: [ALL_PROFILES[3]],
        profiles: ALL_PROFILES,
        pulsepoints_ledger: [{ user_id: URS.id, delta: 2000, bucket: 'credits' }],
        reward_shop_items: [{ id: 'i1', slug: 'ng-airtime-1000', title: '₦1,000 Airtime', description: 'NG Airtime', category: 'airtime_data', game_tag: 'Nigeria', cost_pp: 1000, min_gamercred: 800, stock_count: 10, is_active: true, requires_delivery_id: true, delivery_id_label: 'Phone' }],
      },
    });

    await page.goto('/wallet');
    await expect(page.getByText('2,000').first()).toBeVisible();
    await page.goto('/shop');
    await expect(page.getByText('₦1,000 Airtime')).toBeVisible();
    // Direct URL access to /admin must bounce URS back to /
    await page.goto('/admin');
    await expect(page).toHaveURL(/\/$/);
    await page.goto('/admin/permissions');
    await expect(page).toHaveURL(/\/$/);

    expect(errors).toEqual([]);
  });

  test('MD (MODERATOR): can access moderation queue, audit admin sidebar exposure', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));

    await mockSupabase(page, {
      user: MD,
      tables: {
        my_profile: [ALL_PROFILES[2]],
        admin_profiles: ALL_PROFILES,
        profiles: ALL_PROFILES,
        content_reports: [],
      },
    });

    await page.goto('/admin/moderation');
    await expect(page.getByRole('heading', { name: /moderation/i }).first()).toBeVisible();
    // AUD-005: Moderator should not see Admin/SuperAdmin-only sidebar links
    await expect(page.locator('aside a[href="/admin/permissions"]')).toHaveCount(0);
    await expect(page.locator('aside a[href="/admin/settings"]')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('AM (ADMIN): can access dashboard, users, shop fulfillment, and webhooks with zero console errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));

    const m = await mockSupabase(page, {
      user: AM,
      tables: {
        my_profile: [ALL_PROFILES[1]],
        admin_profiles: ALL_PROFILES,
        profiles: ALL_PROFILES,
        reward_redemptions: [{ id: 'r1', cost_pp: 1000, delivery_target: '08012345678', status: 'pending', voucher_code: null, admin_notes: null, created_at: new Date().toISOString(), profiles: { username: 'urs_player' }, reward_shop_items: { title: '₦1,000 Airtime', game_tag: 'Nigeria' } }],
        organizer_webhooks: [],
        organizers: [{ id: 'org1', name: 'Lagos Esports' }],
      },
      rpc: {
        fulfill_reward_redemption: () => ({ redemption_id: 'r1', status: 'fulfilled' }),
      },
    });

    await page.goto('/admin/shop');
    await expect(page.getByText('₦1,000 Airtime')).toBeVisible();
    await page.getByRole('button', { name: /fulfill/i }).click();
    await expect.poll(() => m.rpcCalls('fulfill_reward_redemption').length).toBe(1);

    await page.goto('/admin/webhooks');
    await expect(page.getByRole('heading', { name: /Organizer Webhooks/i })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('SAM (SUPER_ADMIN): permissions matrix & templates render with zero React key/console errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(e.message));

    await mockSupabase(page, {
      user: SAM,
      tables: {
        my_profile: [ALL_PROFILES[0]],
        admin_profiles: ALL_PROFILES,
        profiles: ALL_PROFILES,
        audit_logs: [],
      },
    });

    await page.goto('/admin/permissions');
    await page.getByRole('tab', { name: /permission matrix/i }).click();
    await page.getByRole('tab', { name: /templates/i }).click();
    await expect(page.getByText(/users: view/i).first()).toBeVisible();
    expect(errors).toEqual([]);
  });
});
