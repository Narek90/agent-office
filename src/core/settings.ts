import { readFileSync } from 'node:fs';
import { isLanguage, type Language } from '../shared/texts';
import { writeJson } from './files';

export interface Settings {
  language: Language;
}

/** Reads settings; a missing or damaged file means defaults, never a crash. */
export function readSettings(file: string, defaults: Settings): Settings {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return { ...defaults };
  }
  const saved = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  return { language: isLanguage(saved['language']) ? saved['language'] : defaults.language };
}

export function writeSettings(file: string, settings: Settings): void {
  writeJson(file, settings);
}
