import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type ElectronApplication, type Page } from '@playwright/test';
import { enter, environment, seed, test } from './office';

const save = (data: string, language: string): void => { writeFileSync(join(data, 'settings.json'), JSON.stringify({ language })); };
const visible = (app: ElectronApplication): Promise<boolean> =>
  app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.isVisible() ?? false);

test('shows the start animation, then opens the office by itself', async ({ launch, data }) => {
  save(data, 'ru');
  const { page } = await launch();
  await expect(page.getByText('Открываем офис')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Подключите модель' })).toBeVisible({ timeout: 6000 });
});

test('any key skips the start animation', async ({ launch, data }) => {
  save(data, 'en');
  const { page } = await launch();
  await expect(page.getByText('Opening the office')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Connect a model' })).toBeVisible({ timeout: 1000 });
});

test('changes the language and remembers it after a restart', async ({ launch, data }) => {
  save(data, 'ru');
  const first = await launch();
  await enter(first.page);
  await first.page.getByRole('radio', { name: 'English' }).check();
  await expect(first.page.getByRole('heading', { name: 'Connect a model' })).toBeVisible();
  await expect(first.page.locator('html')).toHaveAttribute('lang', 'en');
  await expect.poll(() => readFileSync(join(data, 'settings.json'), 'utf8')).toContain('"en"');
  await first.app.close();

  const second = await launch();
  await expect(second.page.getByText('Opening the office')).toBeVisible();
});

test('settings: the theme and the messages are remembered', async ({ launch, data }) => {
  save(data, 'ru');
  seed(data);
  const isDark = (page: Page): Promise<boolean> => page.evaluate("matchMedia('(prefers-color-scheme: dark)').matches");
  const first = await launch();
  // Playwright replaces the theme of the system, unless it is told not to.
  await first.page.emulateMedia({ colorScheme: null });
  await enter(first.page);
  await first.page.getByRole('radio', { name: 'Тёмная' }).check();
  await expect.poll(() => isDark(first.page)).toBe(true);
  await first.page.getByRole('radio', { name: 'Светлая' }).check();
  await expect.poll(() => isDark(first.page)).toBe(false);
  await first.page.getByRole('radio', { name: 'Тёмная' }).check();
  await first.page.getByRole('checkbox', { name: 'Задача готова' }).uncheck();
  await expect.poll(() => JSON.parse(readFileSync(join(data, 'settings.json'), 'utf8')) as unknown).toMatchObject({ theme: 'dark', notifications: { waiting: true, done: false, error: true } });
  await first.app.close();

  const { page } = await launch();
  await page.emulateMedia({ colorScheme: null });
  await enter(page);
  expect(await isDark(page)).toBe(true);
  await expect(page.getByRole('radio', { name: 'Тёмная' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Задача готова' })).not.toBeChecked();
});

test('the error report is shown before it is saved, and exactly that text is saved', async ({ launch, data }, info) => {
  save(data, 'ru');
  seed(data);
  writeFileSync(join(data, 'errors.log'), '2026-12-26T10:00:00Z Failed with sk-ant-secret1234567 in C:\\Secret\n');
  const { app, page } = await launch();
  await enter(page);
  await expect(page.getByText('Программа запущена из исходного кода и сама не обновляется.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Проверить обновления' })).toBeHidden();
  await page.getByRole('button', { name: 'Показать отчёт' }).click();
  const shown = await page.locator('pre.report').innerText();
  expect(shown).toContain('Failed with ***');
  expect(shown).not.toContain('secret1234567');
  expect(shown).not.toContain('Сеня');
  await page.screenshot({ path: info.outputPath('report.png'), fullPage: true });

  const file = join(data, 'отчёт.txt');
  const answer = (canceled: boolean, filePath: string): Promise<void> =>
    app.evaluate(({ dialog }, result) => { dialog.showSaveDialog = () => Promise.resolve(result); }, { canceled, filePath });
  const button = page.getByRole('button', { name: 'Сохранить в файл' });
  await answer(true, '');
  await button.click();
  await expect(page.getByText('Отчёт сохранён')).toBeHidden();
  await answer(false, join(data, 'нет такой папки', 'x.txt'));
  await button.click();
  await expect(page.getByText('Не удалось сохранить. Выберите другую папку.')).toBeVisible();
  await answer(false, file);
  await button.click();
  await expect(page.getByText('Отчёт сохранён')).toBeVisible();
  expect(readFileSync(file, 'utf8').trim()).toBe(shown.trim());

  await app.evaluate(({ shell }) => { shell.openPath = (path) => { (globalThis as unknown as { opened: string }).opened = path; return Promise.resolve(''); }; });
  await page.getByRole('button', { name: 'Лицензии' }).click();
  const licenses = await app.evaluate(() => (globalThis as unknown as { opened: string }).opened);
  const text = readFileSync(licenses, 'utf8');
  for (const name of ['Copyright (c) 2026 Narek90', 'OpenCode', 'ripgrep', 'react', 'electron-updater', 'geologica', 'unbounded']) expect(text).toContain(name);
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
  })).toEqual({ require: 'undefined', process: 'undefined', methods: [
    'addConnection', 'addProject', 'answerQuestion', 'askHr', 'cancelAsking', 'checkConnection', 'checkUpdate', 'continueInterrupted', 'continueTask', 'fireWorker', 'getAppInfo', 'getChanges', 'getOffice', 'getTask', 'getUpdate',
    'giveTask', 'installUpdate', 'listConnections', 'makeReport', 'onOfficeChange', 'onOpenTask', 'onUpdateChange', 'openLicenses', 'openPage', 'planTeam', 'removeConnection', 'removeProject', 'replaceKey', 'resumeTeam', 'returnWorker', 'saveReport', 'saveWorker', 'setLanguage',
    'setLimit', 'setNotifications', 'setSpendingLimits', 'setTheme', 'startTeam', 'stopTask', 'stopTeam', 'undoEdits',
  ] });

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
  await enter(page);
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
