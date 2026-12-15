import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Fails on serious/critical WCAG A/AA violations on key public pages.
const PAGES = ['/', '/games', '/tournaments', '/community', '/signin', '/register', '/forgot-password', '/terms', '/privacy', '/about'];

for (const path of PAGES) {
  test(`a11y: ${path} has no serious or critical violations`, async ({ page }) => {
    await page.goto(path);
    await page.waitForLoadState('networkidle').catch(() => {});
    await page.waitForTimeout(1500); // staggered framer-motion fade-ins must finish or axe reads half-transparent text
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    const bad = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    const summary = bad.map((v) => `${v.id} (${v.impact}) ×${v.nodes.length}: ${v.help}\n   e.g. ${v.nodes[0]?.target.join(' ')}`);
    expect(summary, `\n${summary.join('\n')}`).toEqual([]);
  });
}
