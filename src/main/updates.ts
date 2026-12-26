import { app } from 'electron';
import { autoUpdater } from 'electron-updater';
import type { UpdateSource } from '../core/updates';

const firstCheck = 15_000;
const nextChecks = 6 * 60 * 60 * 1_000;

/** New versions from the releases on GitHub. The updater compares the checksum before it keeps a file. */
export function updateSource(): UpdateSource | null {
  if (!app.isPackaged) return null;
  autoUpdater.logger = null;
  autoUpdater.autoDownload = false;
  // The program is often closed by Windows itself while it shuts down; installing then could break it.
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowDowngrade = false;
  // Every failure also comes from the calls below, but an event that nobody hears would end the program.
  autoUpdater.on('error', () => undefined);
  return {
    find: async () => {
      const found = await autoUpdater.checkForUpdates();
      return found?.isUpdateAvailable ? found.updateInfo.version : null;
    },
    download: async () => { await autoUpdater.downloadUpdate(); },
  };
}

export function checkRegularly(check: () => void): void {
  setTimeout(check, firstCheck);
  setInterval(check, nextChecks);
}

/** The office must be closed before this: the installer replaces the files of the engine too. */
export function installUpdate(): void {
  autoUpdater.quitAndInstall(true, true);
  // The installer could not start, for example an antivirus has taken it away. Then the program simply opens again.
  setTimeout(() => {
    app.relaunch();
    app.exit(0);
  }, 10_000);
}
