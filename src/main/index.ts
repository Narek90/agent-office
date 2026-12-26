import { writeFile } from 'node:fs/promises';
import { homedir, release, totalmem, userInfo } from 'node:os';
import { join } from 'node:path';
import { app, dialog, Menu, nativeTheme, shell } from 'electron';
import { Connections } from '../core/connections/connections';
import { testServices } from '../core/connections/test-services';
import { chooseDataFolder } from '../core/data-folder';
import { makeReport } from '../core/make-report';
import { Office } from '../core/office';
import { Journal } from '../core/report';
import { readSettings, writeSettings, type Settings } from '../core/settings';
import { Store } from '../core/store';
import { Updates } from '../core/updates';
import { engineVersion, OpenCodeEngine } from '../engines/opencode';
import { officeChanged, openTask, updateChanged } from '../shared/api';
import { pages, type ConnectionResult } from '../shared/connections';
import { dollars } from '../shared/money';
import { fill, languageForLocale, texts } from '../shared/texts';
import { registerIpc } from './ipc';
import { keyVault } from './key-vault';
import { createNotifications, type OfficeNotifications } from './notifications';
import { hardenSessions, hardenWebContents } from './security';
import { createTray, type OfficeTray } from './tray';
import { registerUiScheme, serveUi } from './ui-protocol';
import { checkRegularly, installUpdate, updateSource } from './updates';
import { createWindow, type OfficeWindow } from './window';
import { workerWords } from './worker-words';

const dataFolder = chooseDataFolder(app.isPackaged, app.getPath('appData'), process.env['AGENT_OFFICE_DATA_DIR']);
app.setPath('userData', dataFolder);

// Mistakes of the program go to a file on this computer. They leave it only in a report that the person saves.
const hidden = [{ text: homedir(), as: '~' }, { text: userInfo().username, as: '***' }];
const journal = new Journal(join(dataFolder, 'errors.log'), hidden);
const say = console.error.bind(console);
console.error = (...parts: unknown[]) => {
  say(...parts);
  journal.add(...parts);
};
process.on('uncaughtExceptionMonitor', (error) => { journal.add('Uncaught:', error); });

app.enableSandbox();
app.setAppUserModelId(app.isPackaged ? 'com.narek90.office-of-agents' : 'com.narek90.office-of-agents.dev');
// Windows shows messages only for a program that it knows under a constant name.
app.setToastActivatorCLSID(app.isPackaged ? '{bf6be935-91b2-406c-ae57-544aef597436}' : '{0464ef38-8d8b-4c7d-b0d1-8e688c0f839b}');
registerUiScheme();
hardenWebContents();

/** The place of the message about money among those about tasks. */
const moneyMessage = 'money';

let window: OfficeWindow | undefined;
let tray: OfficeTray | undefined;
let office: Office | undefined;
let notifications: OfficeNotifications | undefined;
let officeClosed = false;

// The lock belongs to the data folder, so it is taken after the folder is chosen.
if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => window?.show());
  app.on('before-quit', () => window?.allowClose());
  app.on('will-quit', (event) => {
    // A click would lead nowhere after that.
    notifications?.clear();
    if (!office || officeClosed) {
      tray?.destroy();
      return;
    }
    // The engine must not stay behind, and unfinished tasks must be saved.
    event.preventDefault();
    office.close().catch((error: unknown) => { console.error('The office did not close properly:', error); })
      // Not at once: Electron ignores a new quit until this event is over.
      .finally(() => { officeClosed = true; setImmediate(() => { app.quit(); }); });
  });
  app.whenReady().then(start).catch(fail);
} else {
  app.quit();
}

function start(): void {
  Menu.setApplicationMenu(null);
  hardenSessions();
  serveUi(join(__dirname, '../renderer'));

  const data = app.getPath('userData');
  const file = join(data, 'settings.json');
  let settings = readSettings(file, languageForLocale(app.getLocale()));
  const change = (changes: Partial<Settings>): void => {
    settings = { ...settings, ...changes };
    writeSettings(file, settings);
  };
  nativeTheme.themeSource = settings.theme;

  const connections = new Connections({
    file: join(data, 'connections.json'), vault: keyVault,
    addresses: testServices(app.isPackaged, process.env['AGENT_OFFICE_TEST_SERVICES']),
  });

  const resources = join(app.getAppPath(), 'resources');
  const officeWindow = createWindow(join(resources, 'icon.ico'));
  window = officeWindow;
  const officeTray = createTray(join(resources, 'tray.ico'), settings.language, {
    open: () => { officeWindow.show(); },
    quit: () => { app.quit(); },
  });
  tray = officeTray;
  const messages = createNotifications((taskId) => {
    officeWindow.show();
    if (taskId !== moneyMessage) officeWindow.signal(openTask, taskId);
  });
  notifications = messages;
  officeWindow.onWatched(() => { messages.clear(); });

  const engineFolder = join(app.isPackaged ? process.resourcesPath : app.getAppPath(), 'engine');
  const openOffice = new Office({
    store: new Store(join(data, 'office.db')), connections, limit: settings.limit, spendingLimits: { dayMoney: settings.dayMoney, taskTokens: settings.taskTokens }, copiesFolder: join(data, 'copies'),
    createEngine: (engine) => new OpenCodeEngine({ ...engine, program: join(engineFolder, 'opencode.exe'), dataFolder: join(data, 'engine') }),
    places: {
      home: app.getPath('home'), own: [data],
      system: ['SystemRoot', 'ProgramFiles', 'ProgramFiles(x86)', 'ProgramData'].flatMap((name) => process.env[name] ?? []),
    },
    words: () => workerWords(texts[settings.language]),
    onChange: () => { officeWindow.signal(officeChanged); },
    onNews: (kind, task) => {
      if (settings.notifications[kind] && !officeWindow.isWatched()) messages.show(task.id, fill(texts[settings.language].news[kind], { name: task.worker }), task.title);
    },
    onMoney: (state, spent, limit) => {
      if (!settings.notifications.limit || officeWindow.isWatched()) return;
      const { language } = settings;
      messages.show(moneyMessage, texts[language].moneyNews[state], fill(texts[language].spending.of, { spent: dollars(spent, language), limit: dollars(limit, language) }));
    },
  });
  office = openOffice;

  const updates = new Updates(updateSource(), () => { officeWindow.signal(updateChanged); });
  if (updates.state.kind !== 'off') checkRegularly(() => { void updates.check(); });
  let report = '';

  registerIpc({
    getAppInfo: () => ({ version: app.getVersion(), language: settings.language, theme: settings.theme, notifications: settings.notifications }),
    setLanguage: (language) => {
      officeTray.setLanguage(language);
      change({ language });
    },
    listConnections: () => connections.list(),
    addConnection: async (request) => refreshed(await connections.add(request)),
    replaceKey: async (id, key) => refreshed(await connections.replaceKey(id, key)),
    checkConnection: async (id) => refreshed(await connections.check(id)),
    removeConnection: (id) => refreshed(connections.remove(id)),
    openPage: (page) => shell.openExternal(pages[page]),
    getOffice: () => openOffice.view(),
    getTask: (id) => openOffice.details(id),
    saveWorker: (draft) => openOffice.saveWorker(draft),
    askHr: (request) => openOffice.askHr(request),
    planTeam: (request) => openOffice.planTeam(request),
    cancelAsking: () => { openOffice.cancelAsking(); },
    startTeam: (draft) => openOffice.startTeam(draft),
    resumeTeam: (id, skip) => openOffice.resumeTeam(id, skip),
    stopTeam: (id) => openOffice.stopTeam(id),
    fireWorker: (id) => openOffice.fireWorker(id),
    returnWorker: (id) => openOffice.returnWorker(id),
    addProject: async () => {
      const folder = await officeWindow.chooseFolder(texts[settings.language].projects.choose);
      return folder === null ? null : openOffice.addProject(folder);
    },
    removeProject: (id) => openOffice.removeProject(id),
    giveTask: (request) => openOffice.giveTask(request),
    continueTask: (id, text) => openOffice.continueTask(id, text),
    continueInterrupted: () => openOffice.continueInterrupted(),
    stopTask: (id) => openOffice.stopTask(id),
    answerQuestion: (taskId, questionId, decision, text) => openOffice.answer(taskId, questionId, decision, text),
    getChanges: (id) => openOffice.changes(id),
    undoEdits: (id, path) => openOffice.undo(id, path),
    setLimit: (limit) => {
      change({ limit });
      openOffice.setLimit(limit);
    },
    setSpendingLimits: (limits) => {
      change(limits);
      openOffice.setSpendingLimits(limits);
    },
    setTheme: (theme) => {
      change({ theme });
      nativeTheme.themeSource = theme;
    },
    setNotifications: (wanted) => { change({ notifications: wanted }); },
    getUpdate: () => updates.state,
    checkUpdate: () => updates.check(),
    installUpdate: () => {
      if (updates.state.kind !== 'ready') return;
      openOffice.close().catch((error: unknown) => { console.error('The office did not close properly:', error); })
        .finally(() => { officeClosed = true; installUpdate(); });
    },
    makeReport: () => {
      report = makeReport({
        version: app.getVersion(), engine: engineVersion, system: `Windows ${release()} ${process.arch}`, memory: totalmem(), at: new Date().toISOString(),
        connections: connections.list(), office: openOffice.view(), journal: journal.last(), hidden,
      }, texts[settings.language]);
      return report;
    },
    saveReport: async () => {
      const text = report;
      const file = await officeWindow.chooseFile(`${texts[settings.language].report.file}.txt`);
      if (file === null) return 'cancelled';
      try {
        await writeFile(file, text, 'utf8');
        return 'saved';
      } catch (error) {
        console.error('The report could not be saved:', error);
        return 'failed';
      }
    },
    openLicenses: async () => {
      const problem = await shell.openPath(join(app.isPackaged ? process.resourcesPath : resources, 'licenses.txt'));
      if (problem !== '') throw new Error('The licenses could not be opened');
    },
  });

  function refreshed(result: ConnectionResult): ConnectionResult {
    openOffice.refresh();
    return result;
  }

  officeWindow.load();
}

function fail(error: unknown): void {
  console.error('The app could not start:', error);
  dialog.showErrorBox(texts[languageForLocale(app.getLocale())].appName, texts[languageForLocale(app.getLocale())].startFailed);
  app.exit(1);
}
