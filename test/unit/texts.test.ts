import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isLanguage, languageForLocale, languages, texts } from '../../src/shared/texts';

function flatten(value: object, prefix = ''): [string, string][] {
  return Object.entries(value).flatMap(([key, inner]: [string, unknown]) =>
    typeof inner === 'object' && inner !== null ? flatten(inner, `${prefix}${key}.`) : [[prefix + key, String(inner)]]);
}

describe('texts', () => {
  it('has the same non-empty texts in every language', () => {
    const keys = flatten(texts.ru).map(([key]) => key);
    for (const language of languages) {
      const entries = flatten(texts[language]);
      expect(entries.map(([key]) => key)).toEqual(keys);
      for (const [key, text] of entries) expect(text.trim(), `${language}: ${key}`).not.toBe('');
    }
  });

  it('has no Russian letters left in the English texts', () => {
    for (const [key, text] of flatten(texts.en)) expect(text, key).not.toMatch(/[а-яё]/i);
  });

  it('are all in one file: there are no Russian words in the rest of the program', () => {
    const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((name) => /\.(tsx?|html)$/.test(name) && !name.endsWith('texts.ts'));
    expect(files.length).toBeGreaterThan(40);
    for (const name of files) expect(readFileSync(join('src', name), 'utf8'), name).not.toMatch(/[а-яё]/i);
  });

  it('the window shows no words of its own', () => {
    for (const name of readdirSync('src/ui').filter((file) => file.endsWith('.tsx'))) {
      const code = readFileSync(join('src/ui', name), 'utf8');
      // Words between tags, and words that a screen reader or a hint would say.
      expect(code.match(/<[a-z0-9]+[^<>{}]*>\s*[A-Za-z]{2,}[^<>{}=;()]*<\/|\b(aria-label|title|placeholder|alt)="[^"]+"/g) ?? [], name).toEqual([]);
    }
  });

  it.each([['ru', 'ru'], ['ru-RU', 'ru'], ['RU_ru', 'ru'], ['en-US', 'en'], ['hy-AM', 'en'], ['rup', 'en'], ['', 'en']])(
    'opens for the system locale "%s" in "%s"', (locale, language) => {
      expect(languageForLocale(locale)).toBe(language);
    });

  it('accepts only known languages', () => {
    for (const value of ['fr', '', null, undefined, 1, {}, 'toString']) expect(isLanguage(value)).toBe(false);
  });
});
