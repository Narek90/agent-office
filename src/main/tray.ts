import { Menu, Tray } from 'electron';
import { texts, type Language } from '../shared/texts';

export interface OfficeTray {
  setLanguage(language: Language): void;
  destroy(): void;
}

export function createTray(icon: string, language: Language, actions: { open: () => void; quit: () => void }): OfficeTray {
  const tray = new Tray(icon);
  tray.on('click', actions.open);

  const setLanguage = (next: Language): void => {
    const { appName, tray: labels } = texts[next];
    tray.setToolTip(appName);
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: labels.open, click: actions.open },
      { type: 'separator' },
      { label: labels.quit, click: actions.quit },
    ]));
  };
  setLanguage(language);

  return { setLanguage, destroy: () => { tray.destroy(); } };
}
