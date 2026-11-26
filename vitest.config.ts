import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
  // Unit tests only. DB tests: `npm run test:db`. Browser tests: `npm run test:e2e`.
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
});
