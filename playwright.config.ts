import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'test/ui',
  globalSetup: './test/ui/shortcut.ts',
  timeout: 30_000,
  fullyParallel: true,
  workers: 4,
  forbidOnly: Boolean(process.env['CI']),
  reporter: 'list',
});
