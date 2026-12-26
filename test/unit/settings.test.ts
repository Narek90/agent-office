import { existsSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readSettings, writeSettings } from '../../src/core/settings';

const defaults = { language: 'en', limit: 3, theme: 'system', notifications: { waiting: true, done: true, error: true, limit: true }, dayMoney: 3, taskTokens: 1_000_000 } as const;
let folder: string;
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'офис тест ')); });
// Not rmSync: in Node 24.11 it silently leaves folders with Cyrillic names in place.
afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
  expect(existsSync(folder)).toBe(false);
});

describe('settings', () => {
  it('uses the defaults when there is no file', () => {
    expect(readSettings(join(folder, 'settings.json'), 'en')).toEqual(defaults);
  });

  it('keeps what was saved, creates the folder and leaves no temporary file', () => {
    const file = join(folder, 'новая папка', 'settings.json');
    const saved = { language: 'ru', limit: 5, theme: 'dark', notifications: { waiting: true, done: false, error: true, limit: false }, dayMoney: null, taskTokens: 50_000 } as const;
    writeSettings(file, saved);
    writeSettings(file, saved);
    expect(readSettings(file, 'en')).toEqual(saved);
    expect(readdirSync(join(folder, 'новая папка'))).toEqual(['settings.json']);
  });

  it.each(['', '{', 'null', '[]', '"ru"', '{"language":"xx"}', '{"language":5}', '{"limit":0}', '{"limit":"9"}', '{"limit":2.5}', '{"limit":99}', '{"theme":"pink"}', '{"notifications":5}', '{"dayMoney":0}', '{"dayMoney":"3"}', '{"dayMoney":-1}', '{"taskTokens":1.5}', '{"taskTokens":5}', '{"notifications":{"done":"no"}}'])('survives a damaged file: %s', (content) => {
    const file = join(folder, 'settings.json');
    writeFileSync(file, content);
    expect(readSettings(file, 'en')).toEqual(defaults);
  });
});
