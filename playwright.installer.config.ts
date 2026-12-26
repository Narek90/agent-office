import { defineConfig } from '@playwright/test';

// The real installer on this computer. First: npm run installer && npm run installer:next
export default defineConfig({
  testDir: 'test/installer',
  timeout: 300_000,
  workers: 1,
  forbidOnly: Boolean(process.env['CI']),
  reporter: 'list',
});
