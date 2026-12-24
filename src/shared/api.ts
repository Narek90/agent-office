import type { Language } from './texts';

export interface AppInfo {
  version: string;
  language: Language;
}

/** The complete list of what the window may ask the main process to do. */
export interface OfficeApi {
  getAppInfo(): Promise<AppInfo>;
  setLanguage(language: Language): Promise<void>;
}

export const channels = {
  getAppInfo: 'app:get-info',
  setLanguage: 'app:set-language',
} as const satisfies Record<keyof OfficeApi, string>;
