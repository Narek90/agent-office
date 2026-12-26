import { contextBridge, ipcRenderer } from 'electron';
import { channels, officeChanged, openTask, updateChanged, type OfficeApi, type OfficeBridge } from '../shared/api';

const call = <Name extends keyof OfficeApi>(name: Name) =>
  (...input: Parameters<OfficeApi[Name]>): ReturnType<OfficeApi[Name]> =>
    ipcRenderer.invoke(channels[name], input[0]) as ReturnType<OfficeApi[Name]>;

// Only these methods reach the page; ipcRenderer itself never does.
const signal = (channel: string) => (handler: () => void): (() => void) => {
  // The event object stays here: the page gets only the signal.
  const listener = (): void => { handler(); };
  ipcRenderer.on(channel, listener);
  return () => { ipcRenderer.off(channel, listener); };
};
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
  askHr: call('askHr'),
  planTeam: call('planTeam'),
  cancelAsking: call('cancelAsking'),
  startTeam: call('startTeam'),
  resumeTeam: call('resumeTeam'),
  stopTeam: call('stopTeam'),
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
  getUpdate: call('getUpdate'),
  checkUpdate: call('checkUpdate'),
  installUpdate: call('installUpdate'),
  makeReport: call('makeReport'),
  saveReport: call('saveReport'),
  openLicenses: call('openLicenses'),
  onOfficeChange: signal(officeChanged),
  onUpdateChange: signal(updateChanged),
  onOpenTask: (handler) => {
    const listener = (_event: unknown, taskId: string): void => { handler(taskId); };
    ipcRenderer.on(openTask, listener);
    return () => { ipcRenderer.off(openTask, listener); };
  },
};

contextBridge.exposeInMainWorld('office', api);
