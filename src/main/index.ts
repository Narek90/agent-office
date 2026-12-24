import { join } from 'node:path';
import { app, Menu, shell } from 'electron';
import { Connections } from '../core/connections/connections';
import { testServices } from '../core/connections/test-services';
import { chooseDataFolder } from '../core/data-folder';
import { readSettings, writeSettings } from '../core/settings';
import { pages } from '../shared/connections';
import { languageForLocale } from '../shared/texts';
import { registerIpc } from './ipc';
import { keyVault } from './key-vault';
import { hardenSessions, hardenWebContents } from './security';
import { createTray, type OfficeTray } from './tray';
import { registerUiScheme, serveUi } from './ui-protocol';
import { createWindow, type OfficeWindow } from './window';

const dataFolder = chooseDataFolder(app.isPackaged, app.getPath('appData'), process.env['AGENT_OFFICE_DATA_DIR']);
if (dataFolder) app.setPath('userData', dataFolder);

app.enableSandbox();
app.setAppUserModelId(app.isPackaged ? 'com.narek90.agent-office' : 'com.narek90.agent-office.dev');
registerUiScheme();
hardenWebContents();

let window: OfficeWindow | undefined;
let tray: OfficeTray | undefined;

// The lock belongs to the data folder, so it is taken after the folder is chosen.
if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => window?.show());
  app.on('before-quit', () => window?.allowClose());
  app.on('will-quit', () => tray?.destroy());
  app.whenReady().then(start, fail);
} else {
  app.quit();
}

function start(): void {
  Menu.setApplicationMenu(null);
  hardenSessions();
  serveUi(join(__dirname, '../renderer'));

  const file = join(app.getPath('userData'), 'settings.json');
  let settings = readSettings(file, { language: languageForLocale(app.getLocale()) });

  const connections = new Connections({
    file: join(app.getPath('userData'), 'connections.json'), vault: keyVault,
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

  registerIpc({
    getAppInfo: () => ({ version: app.getVersion(), language: settings.language }),
    setLanguage: (language) => {
      settings = { ...settings, language };
      officeTray.setLanguage(language);
      writeSettings(file, settings);
    },
    listConnections: () => connections.list(),
    addConnection: (request) => connections.add(request),
    replaceKey: (id, key) => connections.replaceKey(id, key),
    checkConnection: (id) => connections.check(id),
    removeConnection: (id) => connections.remove(id),
    openPage: (page) => shell.openExternal(pages[page]),
  });

  officeWindow.load();
}

function fail(error: unknown): void {
  console.error('The app could not start:', error);
  app.exit(1);
}
