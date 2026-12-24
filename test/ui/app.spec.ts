import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron, expect, test as base, type ElectronApplication, type Page } from '@playwright/test';

interface Office { app: ElectronApplication; page: Page }

// Each test gets its own data folder with Cyrillic and spaces in the path, never the user's one.
const test = base.extend<{ data: string; launch: () => Promise<Office> }>({
  // eslint-disable-next-line no-empty-pattern
  data: async ({}, use) => {
    const folder = mkdtempSync(join(tmpdir(), 'Офис агентов тест '));
    await use(folder);
    // Not rmSync: in Node 24.11 it silently leaves folders with Cyrillic names in place.
    await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  },
  launch: async ({ data }, use) => {
    const started: ElectronApplication[] = [];
    await use(async () => {
      const app = await _electron.launch({ args: ['.'], env: environment(data) });
      started.push(app);
      return { app, page: await app.firstWindow() };
    });
    for (const app of started) await app.close().catch(() => undefined);
  },
});

function environment(data: string): Record<string, string> {
  const copy: Record<string, string> = {};
  for (const [name, value] of Object.entries(process.env)) if (value !== undefined) copy[name] = value;
  delete copy['ELECTRON_RUN_AS_NODE'];
  return { ...copy, AGENT_OFFICE_DATA_DIR: data };
}
const save = (data: string, language: string): void => { writeFileSync(join(data, 'settings.json'), JSON.stringify({ language })); };
const visible = (app: ElectronApplication): Promise<boolean> =>
  app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isVisible() ?? false);

test('shows the start animation, then opens the office by itself', async ({ launch, data }) => {
  save(data, 'ru');
  const { page } = await launch();
  await expect(page.getByText('Открываем офис')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Офис открыт' })).toBeVisible({ timeout: 6000 });
});

test('any key skips the start animation', async ({ launch, data }) => {
  save(data, 'en');
  const { page } = await launch();
  await expect(page.getByText('Opening the office')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'The office is open' })).toBeVisible({ timeout: 1000 });
});

test('changes the language and remembers it after a restart', async ({ launch, data }) => {
  save(data, 'ru');
  const first = await launch();
  await first.page.getByRole('button').click();
  await first.page.getByRole('radio', { name: 'English' }).check();
  await expect(first.page.getByRole('heading', { name: 'The office is open' })).toBeVisible();
  await expect(first.page.locator('html')).toHaveAttribute('lang', 'en');
  await expect.poll(() => readFileSync(join(data, 'settings.json'), 'utf8')).toContain('"en"');
  await first.app.close();

  const second = await launch();
  await expect(second.page.getByText('Opening the office')).toBeVisible();
});

test('the window is isolated from the system', async ({ launch }) => {
  const { app, page } = await launch();
  const preferences = await app.evaluate(({ BrowserWindow }) => {
    const contents = BrowserWindow.getAllWindows()[0]?.webContents as unknown as { getLastWebPreferences(): Record<string, unknown> };
    const { contextIsolation, sandbox, nodeIntegration, webSecurity } = contents.getLastWebPreferences();
    return { contextIsolation, sandbox, nodeIntegration, webSecurity };
  });
  expect(preferences).toEqual({ contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true });

  expect(await page.evaluate(() => {
    const scope = globalThis as unknown as Record<string, unknown>;
    return { require: typeof scope['require'], process: typeof scope['process'], methods: Object.keys(scope['office'] as object).sort() };
  })).toEqual({ require: 'undefined', process: 'undefined', methods: ['getAppInfo', 'setLanguage'] });

  expect(await page.evaluate(() => {
    const { office } = globalThis as unknown as { office: { setLanguage(value: unknown): Promise<void> } };
    return office.setLanguage('../../x').then(() => 'accepted', () => 'refused');
  })).toBe('refused');
});

test('the page cannot reach the internet, run inline code, leave or open windows', async ({ launch }) => {
  const { app, page } = await launch();
  const result = await page.evaluate(async () => {
    const scope = globalThis as unknown as {
      document: { createElement(tag: string): { textContent: string }; head: { append(node: unknown): void } };
      open(address: string): unknown; location: { href: string }; injected?: boolean;
    };
    const network = await fetch('https://example.com').then(() => 'open', () => 'blocked');
    const script = scope.document.createElement('script');
    script.textContent = 'globalThis.injected = true';
    scope.document.head.append(script);
    const popup = scope.open('https://example.com') === null ? 'blocked' : 'open';
    scope.location.href = 'https://example.com';
    return { network, popup, injected: scope.injected ?? false };
  });
  expect(result).toEqual({ network: 'blocked', popup: 'blocked', injected: false });
  await page.waitForTimeout(500);
  expect(page.url()).toBe('app://ui/index.html');
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
});

test('closing hides the window; a second start shows it again instead of opening another copy', async ({ launch, data }) => {
  const { app } = await launch();
  await expect.poll(() => visible(app)).toBe(true);
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0]?.close(); });
  await expect.poll(() => visible(app)).toBe(false);

  const electron = await app.evaluate(() => process.execPath);
  const { spawn } = await import('node:child_process');
  const second = spawn(electron, ['.'], { env: environment(data), stdio: 'ignore' });
  const code = await new Promise((done) => second.once('exit', done));
  expect(code).toBe(0);
  await expect.poll(() => visible(app)).toBe(true);
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
});

test('fits the smallest window in both languages', async ({ launch }) => {
  const { app, page } = await launch();
  await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0]?.setSize(400, 300); });
  await page.getByRole('button').click();
  for (const name of ['Русский', 'English']) {
    await page.getByRole('radio', { name }).check();
    const { width, overflow } = await page.evaluate(() => {
      const { document: d, innerWidth } = globalThis as unknown as { document: { documentElement: { scrollWidth: number; clientWidth: number } }; innerWidth: number };
      return { width: innerWidth, overflow: d.documentElement.scrollWidth - d.documentElement.clientWidth };
    });
    expect(width).toBeGreaterThan(780);
    expect(overflow).toBe(0);
  }
});

test('SQLite is available in this Electron version', async ({ launch }) => {
  const { app } = await launch();
  expect(await app.evaluate(() => {
    const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
    const database = new DatabaseSync(':memory:');
    try { return database.prepare('select 1 + 1 as two').get()?.['two']; } finally { database.close(); }
  })).toBe(2);
});
