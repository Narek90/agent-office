import { readFileSync } from 'node:fs';
import { DEFAULT_LIMIT, isLimit } from '../shared/office';
import { isTheme, readNotifications, type Notifications, type Theme } from '../shared/settings';
import { defaultLimits, isDayMoney, isTaskTokens, type SpendingLimits } from '../shared/spending';
import { isLanguage, type Language } from '../shared/texts';
import { writeJson } from './files';

export interface Settings extends SpendingLimits {
  language: Language;
  /** How many tasks may run at once. */
  limit: number;
  theme: Theme;
  notifications: Notifications;
}

/** Reads settings; a missing or damaged file means defaults, never a crash. */
export function readSettings(file: string, language: Language): Settings {
  const defaults: Settings = { language, limit: DEFAULT_LIMIT, theme: 'system', notifications: readNotifications(null), ...defaultLimits };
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
    // Null was chosen by the person; anything else that is not a limit is a mistake in the file.
    dayMoney: saved['dayMoney'] === null || isDayMoney(saved['dayMoney']) ? saved['dayMoney'] : defaults.dayMoney,
    taskTokens: saved['taskTokens'] === null || isTaskTokens(saved['taskTokens']) ? saved['taskTokens'] : defaults.taskTokens,
  };
}

export function writeSettings(file: string, settings: Settings): void {
  writeJson(file, settings);
}
