import { defineConfig, devices } from '@playwright/test';
// Needs: db-up.sh, seed.sql, stack.mjs, and `vite preview --outDir dist-local --port 4174`.
export default defineConfig({
  testDir: '.', workers: 1, timeout: 900_000, reporter: [['line']],
  use: { baseURL: 'http://localhost:4174', ...devices['Desktop Chrome'], channel: 'chrome', actionTimeout: 4_000 },
});
