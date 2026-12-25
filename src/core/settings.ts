import { readFileSync } from 'node:fs';
import { DEFAULT_LIMIT, isLimit } from '../shared/office';
import { isTheme, readNotifications, type Notifications, type Theme } from '../shared/settings';
import { isLanguage, type Language } from '../shared/texts';
import { writeJson } from './files';

export interface Settings {
  language: Language;
  /** How many tasks may run at once. */
  limit: number;
  theme: Theme;
  notifications: Notifications;
}

/** Reads settings; a missing or damaged file means defaults, never a crash. */
export function readSettings(file: string, language: Language): Settings {
  const defaults: Settings = { language, limit: DEFAULT_LIMIT, theme: 'system', notifications: readNotifications(null) };
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return defaults;
  }
  const saved = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  return {
    language: isLanguage(saved['language']) ? saved['language'] : defaults.language,
    limit: isLimit(saved['limit']) ? saved['limit'] : defaults.limit,
    theme: isTheme(saved['theme']) ? saved['theme'] : defaults.theme,
    notifications: readNotifications(saved['notifications']),
  };
}

export function writeSettings(file: string, settings: Settings): void {
  writeJson(file, settings);
}
