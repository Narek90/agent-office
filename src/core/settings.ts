import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { isLanguage, type Language } from '../shared/texts';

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

/** Writes through a temporary file, so a crash cannot leave a half-written one. */
export function writeSettings(file: string, settings: Settings): void {
  mkdirSync(dirname(file), { recursive: true });
  const temporary = `${file}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(settings, null, 2)}\n`, 'utf8');
  renameSync(temporary, file);
}
