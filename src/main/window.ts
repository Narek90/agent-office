import { join } from 'node:path';
import { BrowserWindow } from 'electron';
import { UI_ORIGIN } from '../core/ui-files';

export interface OfficeWindow {
  load(): void;
  show(): void;
  /** After this call closing the window really closes it instead of hiding it. */
  allowClose(): void;
}

export function createWindow(icon: string): OfficeWindow {
  let closing = false;
  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 820,
    minHeight: 600,
    show: false,
    backgroundColor: '#0B4634',
    icon,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      devTools: process.env['AGENT_OFFICE_DEVTOOLS'] === '1',
    },
  });

  const show = (): void => {
    if (window.isDestroyed()) return;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
  };

  window.once('ready-to-show', show);
  // Workers must be able to go on while the window is closed, so it only hides.
  window.on('close', (event) => {
    if (closing) return;
    event.preventDefault();
    window.hide();
  });
  // Windows is shutting down or the user is signing out: do not stand in the way.
  window.on('session-end', () => { closing = true; });

  return {
    load: () => {
      window.loadURL(`${UI_ORIGIN}/index.html`).catch((error: unknown) => {
        console.error('The window could not load:', error);
      });
    },
    show,
    allowClose: () => { closing = true; },
  };
}
