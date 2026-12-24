import { existsSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readSettings, writeSettings } from '../../src/core/settings';

const defaults = { language: 'en' } as const;
let folder: string;
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'офис тест ')); });
// Not rmSync: in Node 24.11 it silently leaves folders with Cyrillic names in place.
afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
  expect(existsSync(folder)).toBe(false);
});

describe('settings', () => {
  it('uses the defaults when there is no file', () => {
    expect(readSettings(join(folder, 'settings.json'), defaults)).toEqual(defaults);
  });

  it('keeps what was saved, creates the folder and leaves no temporary file', () => {
    const file = join(folder, 'новая папка', 'settings.json');
    writeSettings(file, { language: 'ru' });
    writeSettings(file, { language: 'ru' });
    expect(readSettings(file, defaults)).toEqual({ language: 'ru' });
    expect(readdirSync(join(folder, 'новая папка'))).toEqual(['settings.json']);
  });

  it.each(['', '{', 'null', '[]', '"ru"', '{"language":"xx"}', '{"language":5}'])('survives a damaged file: %s', (content) => {
    const file = join(folder, 'settings.json');
    writeFileSync(file, content);
    expect(readSettings(file, defaults)).toEqual(defaults);
  });
});
