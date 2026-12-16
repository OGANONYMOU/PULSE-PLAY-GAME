import { defineConfig, devices } from '@playwright/test';

const CROSS = /(a11y|flows|routes|split-pages|admin-organizer|auth-race)\.spec\.ts/;

export default defineConfig({
  testDir: './e2e',
  testIgnore: '**/local/**', // needs a local database: see e2e/local/run.sh
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list'], ['html', { open: 'never' }]],
  expect: { timeout: 10_000 },
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        ...(process.env.CI ? {} : { channel: 'chrome' }),
      },
    },
    // Cross-browser is opt-in (`npm run test:e2e:cross`): running all three engines in one invocation
    // intermittently hangs worker shutdown on this setup even when every test passes.
    ...(process.env.CROSS_BROWSER ? [
      { name: 'firefox', use: { ...devices['Desktop Firefox'] }, testMatch: CROSS },
      { name: 'webkit', use: { ...devices['Desktop Safari'] }, testMatch: CROSS },
    ] : []),
  ],
  webServer: {
    // Test the production bundle (what actually ships) rather than the on-demand dev compiler.
    command: 'npm run build && npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    // Dedicated port + always fresh build: never reuse someone's dev server (it has real env and unbuilt code).
    reuseExistingServer: false,
    timeout: 180_000,
    // Tests must not need a real backend: fall back to a dummy project (requests simply fail).
    env: {
      VITE_SUPABASE_URL: process.env.VITE_SUPABASE_URL ?? 'https://e2e-placeholder.supabase.co',
      VITE_SUPABASE_ANON_KEY: process.env.VITE_SUPABASE_ANON_KEY ?? 'e2e-placeholder-anon-key',
    },
  },
});
