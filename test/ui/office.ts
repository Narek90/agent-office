import { mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../../src/core/store';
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
      // Tests must not send messages to the real screen. They are collected here instead.
      await app.evaluate(({ Notification }) => {
        const shown: Electron.Notification[] = [];
        (globalThis as unknown as { shown: Electron.Notification[] }).shown = shown;
        Notification.prototype.show = function show(this: Electron.Notification) { shown.push(this); };
        Notification.prototype.close = function close(this: Electron.Notification) { shown.splice(shown.indexOf(this), 1); };
      });
      return { app, page: await app.firstWindow() };
    });
    for (const app of started) await app.close().catch(() => undefined);
  },
});

/** Somebody worked here before, so the program opens the office and not the first start. */
export function seed(data: string): void {
  const store = new Store(join(data, 'office.db'));
  store.saveWorker({ id: 'old', name: 'Сеня', role: 'writer', instruction: '', connectionId: '', modelId: '', mode: 'look', fired: true });
  store.close();
}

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
