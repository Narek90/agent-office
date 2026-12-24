import type { ConnectionResult, ConnectionView, NewConnection, PageName } from './connections';
import type { Language } from './texts';

export interface AppInfo {
  version: string;
  language: Language;
}

/** The complete list of what the window may ask the main process to do. Keys go in and never come back. */
export interface OfficeApi {
  getAppInfo(): Promise<AppInfo>;
  setLanguage(language: Language): Promise<void>;
  listConnections(): Promise<ConnectionView[]>;
  addConnection(request: NewConnection): Promise<ConnectionResult>;
  replaceKey(request: { id: string; key: string }): Promise<ConnectionResult>;
  checkConnection(id: string): Promise<ConnectionResult>;
  removeConnection(id: string): Promise<ConnectionResult>;
  /** Opens one of the known pages in the browser. */
  openPage(page: PageName): Promise<void>;
}

export const channels = {
  getAppInfo: 'app:get-info',
  setLanguage: 'app:set-language',
  listConnections: 'connections:list',
  addConnection: 'connections:add',
  replaceKey: 'connections:replace-key',
  checkConnection: 'connections:check',
  removeConnection: 'connections:remove',
  openPage: 'app:open-page',
} as const satisfies Record<keyof OfficeApi, string>;
