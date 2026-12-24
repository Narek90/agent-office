import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import { isUiAddress } from '../core/ui-files';
import { channels, type AppInfo } from '../shared/api';
import { isPageName, services, type ConnectionResult, type ConnectionView, type NewConnection, type PageName, type Service } from '../shared/connections';
import { isLanguage, type Language } from '../shared/texts';

export interface IpcHandlers {
  getAppInfo(): AppInfo;
  setLanguage(language: Language): void;
  listConnections(): ConnectionView[];
  addConnection(request: NewConnection): Promise<ConnectionResult>;
  replaceKey(id: string, key: string): Promise<ConnectionResult>;
  checkConnection(id: string): Promise<ConnectionResult>;
  removeConnection(id: string): ConnectionResult;
  openPage(page: PageName): Promise<void>;
}

/** Registers the allowed methods. Each one checks who is asking and what was sent. */
export function registerIpc(handlers: IpcHandlers): void {
  handle(channels.getAppInfo, () => handlers.getAppInfo());
  handle(channels.setLanguage, (language) => {
    if (!isLanguage(language)) throw new Error('Unknown language');
    handlers.setLanguage(language);
  });
  handle(channels.listConnections, () => handlers.listConnections());
  handle(channels.addConnection, (request) => {
    const { service, key, name, address, model } = fields(request);
    if (!services.includes(service as Service)) throw new Error('Unknown service');
    return handlers.addConnection({ service: service as Service, key: text(key), name: text(name), address: text(address), model: text(model) });
  });
  handle(channels.replaceKey, (request) => {
    const { id, key } = fields(request);
    return handlers.replaceKey(text(id), text(key));
  });
  handle(channels.checkConnection, (id) => handlers.checkConnection(text(id)));
  handle(channels.removeConnection, (id) => handlers.removeConnection(text(id)));
  handle(channels.openPage, (page) => {
    if (!isPageName(page)) throw new Error('Unknown page');
    return handlers.openPage(page);
  });
}

function fields(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null) throw new Error('Wrong request');
  return value as Record<string, unknown>;
}

function text(value: unknown): string {
  // The value itself is not mentioned: it could be a key.
  if (typeof value !== 'string' || value.length > 5_000) throw new Error('Wrong request');
  return value;
}

function handle(channel: string, run: (argument: unknown) => unknown): void {
  ipcMain.handle(channel, (event: IpcMainInvokeEvent, argument: unknown) => {
    const frame = event.senderFrame;
    if (!frame || frame.parent || !isUiAddress(frame.url)) throw new Error('Request refused');
    return run(argument);
  });
}
