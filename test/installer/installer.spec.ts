import { execFile, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { promisify } from 'node:util';
import { chromium, expect, test, type Browser, type Page } from '@playwright/test';
import { Store } from '../../src/core/store';
import { freePort, killTree } from '../../src/engines/engine-process';
import { FakeModel } from '../fake-models/fake-model';
import { enter } from '../ui/office';

const run = promisify(execFile);
const need = (name: string): string => {
  const value = process.env[name];
  if (value === undefined) throw new Error(`No ${name}`);
  return value;
};
const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
const setup = (number: string, folder: string): string => join(folder, `Office-of-Agents-Setup-${number}.exe`);
const next = '99.0.0';

// Everything that the installer and the program leave outside the folder of the test.
const data = join(need('APPDATA'), 'Office of Agents');
const cache = join(need('LOCALAPPDATA'), 'office-of-agents-updater');
const usual = join(need('LOCALAPPDATA'), 'Programs', 'office-of-agents');
const startMenu = join(need('APPDATA'), 'Microsoft', 'Windows', 'Start Menu', 'Programs');
const shortcut = join(startMenu, 'Офис агентов (новый).lnk');
const registry = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\5324b74f-513f-5629-9963-50f17da5ff29';
const installedVersion = (): Promise<string | null> =>
  run('reg.exe', ['query', registry, '/v', 'DisplayVersion'], { windowsHide: true }).then(({ stdout }) => /REG_SZ\s+(\S+)/.exec(stdout)?.[1] ?? null, () => null);
/** The older program with a similar name. It must stay exactly as it was. */
const older = async (): Promise<string> => {
  const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    `Get-ChildItem -LiteralPath "$env:LOCALAPPDATA\\Programs\\agent-office","$env:APPDATA\\Agent Office\\office",([Environment]::GetFolderPath('Programs')+'\\Agent Office.lnk'),([Environment]::GetFolderPath('Programs')+'\\Офис агентов.lnk'),([Environment]::GetFolderPath('Desktop')+'\\Офис агентов.lnk') -Recurse -File -ErrorAction SilentlyContinue | ForEach-Object { "$($_.FullName) $($_.Length) $($_.LastWriteTimeUtc.Ticks)" }; exit 0`], { windowsHide: true, maxBuffer: 2 ** 26 });
  return stdout;
};

/** Until this is known, nothing may be cleaned: it could be a real copy. */
let free = false;
let root: string;
let program: string;
let model: FakeModel;
let running: { pid: number; browser: Browser } | null = null;

/** As on a computer of a person who does not write programs: no Git and no Node.js. */
const plain = (): NodeJS.ProcessEnv => {
  const windows = need('SystemRoot');
  const copy = { ...process.env };
  for (const name of Object.keys(copy)) if (/^(path|shell|msystem|node_.*|npm_.*|electron_.*|git_.*)$/i.test(name)) Reflect.deleteProperty(copy, name);
  return { ...copy, Path: [join(windows, 'System32'), windows, join(windows, 'System32', 'WindowsPowerShell', 'v1.0')].join(';') };
};
const open = async (): Promise<Page> => {
  const port = await freePort();
  const child = spawn(program, [`--remote-debugging-port=${String(port)}`], { env: plain(), stdio: 'ignore' });
  if (child.pid === undefined) throw new Error('Not started');
  let browser: Browser | null = null;
  await expect.poll(async () => {
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${String(port)}`).catch(() => null);
    return browser?.contexts()[0]?.pages().length ?? 0;
  }, { timeout: 60_000 }).toBeGreaterThan(0);
  const found = browser as Browser | null;
  const page = found?.contexts()[0]?.pages()[0];
  if (!found || !page) throw new Error('No window');
  running = { pid: child.pid, browser: found };
  return page;
};
const close = async (): Promise<void> => {
  if (!running) return;
  const { pid, browser } = running;
  running = null;
  await browser.close().catch(() => undefined);
  await killTree(pid);
};
/** Only the processes that were started from the folder of this test. */
const ours = async (): Promise<number[]> => {
  const { stdout } = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath } | ForEach-Object { "$($_.ProcessId) $($_.ExecutablePath)" }'], { windowsHide: true });
  return stdout.split(/\r?\n/).filter((line) => line.toLowerCase().includes(root.toLowerCase())).map((line) => Number.parseInt(line, 10));
};
/** NSIS takes everything after /D= as the folder, so the usual quotes must not be added. */
const install = (file: string, folder: string): Promise<void> => new Promise((resolve, reject) => {
  spawn(file, ['/S', `/D=${folder}`], { windowsVerbatimArguments: true, stdio: 'ignore' })
    .once('error', reject).once('exit', (code) => { if (code === 0) resolve(); else reject(new Error(`The installer ended with ${String(code)}`)); });
});

test.beforeAll(async () => {
  // A real copy with real data must never be touched by a test.
  for (const path of [data, cache, usual, shortcut]) if (existsSync(path)) throw new Error(`Already here, so the test does not begin: ${path}`);
  if (await installedVersion() !== null) throw new Error('The program is already installed, so the test does not begin');
  free = true;
  root = realpathSync.native(mkdtempSync(join(tmpdir(), 'Проверка установки ')));
  program = join(root, 'Мои программы', 'Офис агентов', 'OfficeOfAgents.exe');
  model = new FakeModel('openai');
  await model.start();
});
test.afterAll(async () => {
  if (!free) return;
  await close();
  for (const pid of await ours()) await killTree(pid);
  const uninstaller = join(root, 'Мои программы', 'Офис агентов', 'Uninstall OfficeOfAgents.exe');
  if (existsSync(uninstaller)) await run(uninstaller, ['/S', `_?=${join(uninstaller, '..')}`], { windowsVerbatimArguments: true }).catch(() => undefined);
  await model.stop();
  for (const folder of [root, data, cache]) await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
});

test('installs, works without Git, updates over the old version, and leaves the data after removing', async () => {
  const info = test.info();
  const before = await older();
  const project = join(root, 'Папка клиента');
  mkdirSync(project);
  mkdirSync(data);
  writeFileSync(join(data, 'settings.json'), JSON.stringify({ language: 'ru' }));
  writeFileSync(join(data, 'connections.json'), JSON.stringify({ connections: [{
    id: 'c', service: 'other', name: 'Проверка', address: model.baseUrl, key: null, problem: null, checkedAt: new Date().toISOString(), suggested: {}, smallContext: null,
    models: [{ id: 'm', name: 'm', contextTokens: 100_000, outputTokens: 8_000, price: null }],
  }] }));
  const store = new Store(join(data, 'office.db'));
  store.saveWorker({ id: 'w', name: 'Вера', role: 'writer', instruction: '', connectionId: 'c', modelId: 'm', mode: 'edit', fired: false });
  store.saveProject({ id: 'p', name: 'Папка клиента', path: project, removed: false });
  store.close();

  await install(setup(version, 'dist'), join(program, '..'));
  expect(await installedVersion()).toBe(version);
  for (const path of [program, shortcut, join(program, '..', 'resources', 'engine', 'opencode.exe'), join(program, '..', 'resources', 'licenses.txt')]) expect(existsSync(path), path).toBe(true);
  expect(existsSync(join(program, '..', 'resources', 'engine', 'opencode.download.exe'))).toBe(false);

  // The new version comes from this computer instead of GitHub.
  const asked: string[] = [];
  const releases = http.createServer((request, response) => {
    const name = basename((request.url ?? '').split('?')[0] ?? '');
    asked.push(name);
    const file = join('dist', 'next', name);
    if (name === '' || !existsSync(file)) { response.writeHead(404).end(); return; }
    const content = readFileSync(file);
    const [, from, to] = /^bytes=(\d+)-(\d+)$/.exec(request.headers.range ?? '') ?? [];
    if (from !== undefined && to !== undefined) response.writeHead(206, { 'content-range': `bytes ${from}-${to}/${String(content.length)}` }).end(content.subarray(Number(from), Number(to) + 1));
    else response.writeHead(200, { 'content-length': content.length }).end(content);
  });
  await new Promise<void>((resolve) => { releases.listen(0, '127.0.0.1', resolve); });
  writeFileSync(join(program, '..', 'resources', 'app-update.yml'), `provider: generic\nurl: http://127.0.0.1:${String((releases.address() as AddressInfo).port)}\nupdaterCacheDirName: office-of-agents-updater\n`);

  try {
    let page = await open();
    await enter(page);
    model.choose = ({ body }) => JSON.stringify(body).includes('toolu_fake') ? { text: 'Записал.' } : { tool: 'write', input: { filePath: join(project, 'привет.txt'), content: 'Привет' } };
    await page.getByRole('button', { name: 'Дать задачу' }).first().click();
    await page.getByRole('textbox', { name: 'Что сделать' }).fill('Напиши привет');
    await page.getByRole('checkbox', { name: 'Папка клиента' }).check();
    await page.getByRole('button', { name: 'Поставить задачу' }).click();
    await expect.poll(() => existsSync(join(project, 'привет.txt')), { timeout: 90_000 }).toBe(true);
    await page.getByRole('navigation').getByRole('button', { name: 'История' }).click();
    await expect(page.getByText('Готово', { exact: true }).last()).toBeVisible({ timeout: 30_000 });

    await page.getByRole('navigation').getByRole('button', { name: 'Настройки' }).click();
    await page.getByRole('button', { name: 'Показать отчёт' }).click();
    const report = await page.locator('pre.report').innerText();
    expect(report).toContain(version);
    for (const secret of [homedir(), 'Вера', 'Папка клиента', 'Напиши привет']) expect(report).not.toContain(secret);

    // The program looks by itself soon after the start.
    await page.getByRole('navigation').getByRole('button', { name: 'Офис' }).click();
    await expect(page.getByText(`Есть версия ${next}`)).toBeVisible({ timeout: 120_000 });
    await page.screenshot({ path: info.outputPath('update-office.png') });
    await page.getByRole('button', { name: 'Обновить и перезапустить' }).click();
    await page.getByRole('button', { name: 'Обновить и перезапустить' }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath('update-settings.png') });
    expect(await installedVersion()).toBe(version);
    await page.getByRole('button', { name: 'Обновить и перезапустить' }).click();
    await expect.poll(installedVersion, { timeout: 120_000 }).toBe(next);
    // It opens again by itself.
    await expect.poll(async () => (await ours()).length, { timeout: 60_000 }).toBeGreaterThan(0);
    await running?.browser.close().catch(() => undefined);
    running = null;
    for (const pid of await ours()) await killTree(pid);

    page = await open();
    await enter(page);
    await expect(page.getByText(`Версия ${next}`)).toBeVisible();
    await page.getByRole('navigation').getByRole('button', { name: 'История' }).click();
    await expect(page.getByText('Напиши привет').first()).toBeVisible();
    await close();
    await expect.poll(async () => (await ours()).length).toBe(0);
  } finally {
    await new Promise((resolve) => { releases.close(resolve); releases.closeAllConnections(); });
  }

  await run(join(program, '..', 'Uninstall OfficeOfAgents.exe'), ['/S']);
  await expect.poll(installedVersion, { timeout: 60_000 }).toBeNull();
  await expect.poll(() => existsSync(program), { timeout: 60_000 }).toBe(false);
  expect(existsSync(shortcut)).toBe(false);
  expect(existsSync(join(data, 'office.db'))).toBe(true);
  expect(readFileSync(join(project, 'привет.txt'), 'utf8')).toBe('Привет');
  expect(await older()).toBe(before);
});
