import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import { isUiAddress } from '../core/ui-files';
import { channels, type AppInfo } from '../shared/api';
import { isLanguage, type Language } from '../shared/texts';

export interface IpcHandlers {
  getAppInfo(): AppInfo;
  setLanguage(language: Language): void;
}

/** Registers the allowed methods. Each one checks who is asking and what was sent. */
export function registerIpc(handlers: IpcHandlers): void {
  handle(channels.getAppInfo, () => handlers.getAppInfo());
  handle(channels.setLanguage, (language) => {
    if (!isLanguage(language)) throw new Error('Unknown language');
    handlers.setLanguage(language);
  });
}

function handle(channel: string, run: (argument: unknown) => unknown): void {
  ipcMain.handle(channel, (event: IpcMainInvokeEvent, argument: unknown) => {
    const frame = event.senderFrame;
    if (!frame || frame.parent || !isUiAddress(frame.url)) throw new Error('Request refused');
    return run(argument);
  });
}
