import { contextBridge, ipcRenderer } from 'electron';
import { channels, type OfficeApi } from '../shared/api';

const call = <Name extends keyof OfficeApi>(name: Name) =>
  (...input: Parameters<OfficeApi[Name]>): ReturnType<OfficeApi[Name]> =>
    ipcRenderer.invoke(channels[name], input[0]) as ReturnType<OfficeApi[Name]>;

// Only these methods reach the page; ipcRenderer itself never does.
const api: OfficeApi = {
  getAppInfo: call('getAppInfo'),
  setLanguage: call('setLanguage'),
  listConnections: call('listConnections'),
  addConnection: call('addConnection'),
  replaceKey: call('replaceKey'),
  checkConnection: call('checkConnection'),
  removeConnection: call('removeConnection'),
  openPage: call('openPage'),
};

contextBridge.exposeInMainWorld('office', api);
