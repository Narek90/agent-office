import { contextBridge, ipcRenderer } from 'electron';
import { channels, type OfficeApi } from '../shared/api';

// Only these methods reach the page; ipcRenderer itself never does.
const api: OfficeApi = {
  getAppInfo: () => ipcRenderer.invoke(channels.getAppInfo) as ReturnType<OfficeApi['getAppInfo']>,
  setLanguage: (language) => ipcRenderer.invoke(channels.setLanguage, language) as Promise<void>,
};

contextBridge.exposeInMainWorld('office', api);
