import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeReport, type ReportFacts } from '../../src/core/make-report';
import { clean, Journal } from '../../src/core/report';
import { Updates, type UpdateSource } from '../../src/core/updates';
import { engineVersion } from '../../src/engines/opencode';
import type { TaskView } from '../../src/shared/office';
import { texts } from '../../src/shared/texts';
import { engine } from '../../scripts/engine-package.mjs';
import { quiet } from './office-setup';

const home = 'C:\\Users\\Анна Петрова';
const hidden = [{ text: home, as: '~' }, { text: 'Анна Петрова', as: '***' }];
const key = 'sk-ant-api03-AbCdEf123456-Zz';

describe('cleaning a text for a report', () => {
  it.each([
    [`wrong key ${key} here`, 'wrong key *** here'],
    ['Authorization: Bearer abc.def-1', 'Authorization: Bearer ***'],
    ['{"api_key":"short1","x":1}', '{"api_key":"***","x":1}'],
    ['PASSWORD=qwerty; next', 'PASSWORD=***; next'],
    ['x-api-key: abc', 'x-api-key: ***'],
    ['GET https://user:pw@example.com/v1/models?key=abc#x failed', 'GET https://example.com/v1/models failed'],
    ['mail me@example.com', 'mail ***'],
    ['id 0a1b2c3d4e5f60718293a4b5c6d7e8f901', 'id ***'],
    ['key AIzaSyA1234567890', 'key ***'],
  ])('%s', (text, expected) => { expect(clean(text)).toBe(expected); });

  it('leaves ordinary words alone', () => {
    const text = 'ENOENT: no such file or directory, 429 rate_limit_error, claude-haiku-5-5, port 51234';
    expect(clean(text)).toBe(text);
  });

  it('hides folders however they are written, the inner one first', () => {
    const all = [...hidden, { text: `${home}\\Сайт клиента`, as: '<папка>' }];
    expect(clean(`${home}\\Сайт клиента\\a.txt`, all)).toBe('<папка>\\a.txt');
    expect(clean('open c:/users/анна петрова/x and C:\\\\Users\\\\Анна Петрова\\\\y', all)).toBe('open ~/x and ~\\\\y');
    expect(clean('by Анна Петрова', all)).toBe('by ***');
  });
});

describe('the journal and the report', () => {
  let folder: string;
  beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'журнал ')); });
  afterEach(async () => { await rm(folder, { recursive: true, force: true }); });

  it('never writes a key or a home folder to the disk, and stays small', () => {
    const file = join(folder, 'errors.log');
    writeFileSync(file, 'old\n'.repeat(100_000));
    const journal = new Journal(file, hidden);
    expect(readFileSync(file).length).toBe(100_000);
    journal.add('Failed:', new Error(`${key} in ${home}\\x`), { token: key });
    const saved = readFileSync(file, 'utf8');
    expect(saved).toContain('Failed: Error: *** in ~\\x');
    expect(saved).not.toContain('AbCdEf');
    expect(journal.last().split('\n').length).toBeLessThanOrEqual(100);
  });

  it('does not fail when it cannot write', () => {
    const journal = new Journal(folder, []);
    expect(() => { journal.add('x'); }).not.toThrow();
    expect(journal.last()).toBe('');
  });

  it('has numbers and errors, but no names, texts, folders or keys', () => {
    const task = (changes: Partial<TaskView>): TaskView => ({
      id: 't', workerId: 'w', projectId: 'p', title: 'Секретная задача', state: 'error', reason: null, detail: '', createdAt: '', startedAt: null, endedAt: '2026-12-26T10:00:00Z',
      wait: null, questions: [], action: null, retry: null, spent: [], portion: 0, ...changes,
    });
    const facts: ReportFacts = {
      version: '1.2.3', engine: '1.19.6', system: 'Windows 10', memory: 16 * 1024 ** 3, at: 'now', hidden, journal: `lost D:\\Клиент\\a and ${key}`,
      connections: [{ id: 'c', service: 'other', name: 'Мой сервис', address: 'https://secret.example/v1', hasKey: true, problem: null, checkedAt: '', models: [], suggested: {}, smallContext: null }],
      office: {
        workers: [{ id: 'w', name: 'Вера Тайная', role: 'writer', instruction: 'Тайна', connectionId: 'c', modelId: 'm', mode: 'ask', fired: false }],
        projects: [{ id: 'p', path: 'D:\\Клиент', name: 'Клиент', removed: false }],
        tasks: [task({ reason: 'no-money', detail: `at D:\\Клиент\\b https://secret.example/v1/chat ${key}` }), task({ state: 'stopped', reason: 'by-you', detail: 'MINE' }), task({ state: 'done' })],
        limit: 3, hiring: [], planning: [], teams: [], spendingLimits: { dayMoney: null, taskTokens: 5_000 },
      },
    };
    for (const language of ['ru', 'en'] as const) {
      const report = makeReport(facts, texts[language]);
      for (const wanted of ['1.2.3', 'Windows 10', '16', 'other', 'error 1, stopped 1, done 1', 'no-money', '5000']) expect(report).toContain(wanted);
      for (const secret of ['Секретная', 'Вера', 'Тайна', 'Мой сервис', 'Клиент', 'secret.example', 'AbCdEf', 'MINE']) expect(report).not.toContain(secret);
    }
  });

  it('names the engine that is really inside', () => { expect(engineVersion).toBe(engine.version); });
});

describe('new versions', () => {
  const source = (found: string | null, download = () => Promise.resolve()) => ({ find: vi.fn(() => Promise.resolve(found)), download: vi.fn(download) }) satisfies UpdateSource;

  it('downloads a new version once and waits for the person', async () => {
    const kinds: string[] = [];
    const from = source('2.0.0');
    const updates: Updates = new Updates(from, () => { kinds.push(updates.state.kind); });
    await Promise.all([updates.check(), updates.check()]);
    await updates.check();
    expect(kinds).toEqual(['checking', 'downloading', 'ready']);
    expect(updates.state).toEqual({ kind: 'ready', version: '2.0.0' });
    expect(from.find).toHaveBeenCalledTimes(1);
  });

  it('can be asked again after a failure or when there was nothing new', async () => {
    quiet();
    const broken = new Updates(source('2.0.0', () => Promise.reject(new Error('net::ERR_INTERNET_DISCONNECTED'))), () => undefined);
    await broken.check();
    expect(broken.state.kind).toBe('failed');
    const from = source(null);
    const updates = new Updates(from, () => undefined);
    await updates.check();
    await updates.check();
    expect(updates.state.kind).toBe('latest');
    expect(from.find).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['net::ERR_INTERNET_DISCONNECTED', 'failed'],
    ['Unable to find latest version on GitHub, please ensure a production release exists: Error: net::ERR_NAME_NOT_RESOLVED', 'failed'],
    ['connect ECONNREFUSED 127.0.0.1:443', 'failed'], ['Request timed out', 'failed'],
    ['No published versions on GitHub', 'unavailable'],
    ['Cannot find latest.yml in the latest release artifacts: HttpError: 404', 'unavailable'],
    ['sha512 checksum mismatch', 'unavailable'],
  ])('blames the internet only when it is guilty: %s', async (message, kind) => {
    quiet();
    const updates = new Updates({ find: () => Promise.reject(new Error(message)), download: () => Promise.resolve() }, () => undefined);
    await updates.check();
    expect(updates.state.kind).toBe(kind);
  });

  it('does nothing in a copy from the source code', async () => {
    const updates = new Updates(null, () => undefined);
    await updates.check();
    expect(updates.state.kind).toBe('off');
  });
});
