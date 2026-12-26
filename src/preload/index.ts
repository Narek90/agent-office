import { contextBridge, ipcRenderer } from 'electron';
import { channels, officeChanged, openTask, type OfficeApi, type OfficeBridge } from '../shared/api';

const call = <Name extends keyof OfficeApi>(name: Name) =>
  (...input: Parameters<OfficeApi[Name]>): ReturnType<OfficeApi[Name]> =>
    ipcRenderer.invoke(channels[name], input[0]) as ReturnType<OfficeApi[Name]>;

// Only these methods reach the page; ipcRenderer itself never does.
const api: OfficeBridge = {
  getAppInfo: call('getAppInfo'),
  setLanguage: call('setLanguage'),
  listConnections: call('listConnections'),
  addConnection: call('addConnection'),
  replaceKey: call('replaceKey'),
  checkConnection: call('checkConnection'),
  removeConnection: call('removeConnection'),
  openPage: call('openPage'),
  getOffice: call('getOffice'),
  getTask: call('getTask'),
  saveWorker: call('saveWorker'),
  fireWorker: call('fireWorker'),
  returnWorker: call('returnWorker'),
  addProject: call('addProject'),
  removeProject: call('removeProject'),
  giveTask: call('giveTask'),
  continueTask: call('continueTask'),
  continueInterrupted: call('continueInterrupted'),
  stopTask: call('stopTask'),
  answerQuestion: call('answerQuestion'),
  getChanges: call('getChanges'),
  undoEdits: call('undoEdits'),
  setLimit: call('setLimit'),
  setSpendingLimits: call('setSpendingLimits'),
  setTheme: call('setTheme'),
  setNotifications: call('setNotifications'),
  onOfficeChange: (handler) => {
    // The event object stays here: the page gets only the signal.
    const listener = (): void => { handler(); };
    ipcRenderer.on(officeChanged, listener);
    return () => { ipcRenderer.off(officeChanged, listener); };
  },
  onOpenTask: (handler) => {
    const listener = (_event: unknown, taskId: string): void => { handler(taskId); };
    ipcRenderer.on(openTask, listener);
    return () => { ipcRenderer.off(openTask, listener); };
  },
};

contextBridge.exposeInMainWorld('office', api);
