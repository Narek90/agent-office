import { mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, test as base, type ElectronApplication, type Page } from '@playwright/test';

export interface Office { app: ElectronApplication; page: Page }

// Each test gets its own data folder with Cyrillic and spaces in the path, never the user's one.
export const test = base.extend<{ data: string; launch: (extra?: Record<string, string>) => Promise<Office> }>({
  // eslint-disable-next-line no-empty-pattern
  data: async ({}, use) => {
    const folder = mkdtempSync(join(tmpdir(), 'Офис агентов тест '));
    await use(folder);
    // Not rmSync: in Node 24.11 it silently leaves folders with Cyrillic names in place.
    await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  },
  launch: async ({ data }, use) => {
    const started: ElectronApplication[] = [];
    await use(async (extra = {}) => {
      const app = await _electron.launch({ args: ['.'], env: { ...environment(data), ...extra } });
      started.push(app);
      return { app, page: await app.firstWindow() };
    });
    for (const app of started) await app.close().catch(() => undefined);
  },
});

/** Skips the start animation, unless it is already over. */
export async function enter(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^(Пропустить заставку|Skip intro)$/ }).click({ timeout: 3_000 }).catch(() => undefined);
}

export function environment(data: string): Record<string, string> {
  const copy: Record<string, string> = {};
  for (const [name, value] of Object.entries(process.env)) if (value !== undefined) copy[name] = value;
  delete copy['ELECTRON_RUN_AS_NODE'];
  return { ...copy, AGENT_OFFICE_DATA_DIR: data };
}
