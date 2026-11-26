import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // Unit tests only. DB tests: `npm run test:db`. Browser tests: `npm run test:e2e`.
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
});
