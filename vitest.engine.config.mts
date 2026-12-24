import { defineConfig } from 'vitest/config';

// These tests start the real engine, so they need "npm run engine" first.
export default defineConfig({
  test: { include: ['test/engine/**/*.test.ts'], testTimeout: 45_000, hookTimeout: 30_000, maxWorkers: 4 },
});
