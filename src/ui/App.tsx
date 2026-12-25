import { useEffect, useState } from 'react';
import type { AppInfo } from '../shared/api';
import type { ConnectionView } from '../shared/connections';
import type { OfficeView } from '../shared/office';
import { texts } from '../shared/texts';
import { FirstRun } from './FirstRun';
import { Home } from './Home';
import type { Look } from './SettingsScreen';
import { StartScreen } from './StartScreen';
import { useKeptFocus, useOffice } from './useOffice';

interface AppProps { info: AppInfo; connections: ConnectionView[]; office: OfficeView }

export function App({ info, connections: atStart, office: officeAtStart }: AppProps) {
  const [starting, setStarting] = useState(true);
  const [{ language, theme, notifications }, setLook] = useState<Look>(info);
  const [saveFailed, setSaveFailed] = useState(false);
  const [connections, setConnections] = useState(atStart);
  const office = useOffice(officeAtStart);
  // Somebody has been hired once, so the person knows the way.
  const [ready, setReady] = useState(officeAtStart.workers.length > 0);
  const t = texts[language];
  useKeptFocus();

  useEffect(() => {
    document.documentElement.lang = language;
    document.title = texts[language].appName;
  }, [language]);

  const change = (next: Partial<Look>): void => {
    setLook((before) => ({ ...before, ...next }));
    Promise.all([
      next.language && window.office.setLanguage(next.language),
      next.theme && window.office.setTheme(next.theme),
      next.notifications && window.office.setNotifications(next.notifications),
    ]).then(() => { setSaveFailed(false); }, () => { setSaveFailed(true); });
  };

  if (starting) return <StartScreen texts={t} onDone={() => { setStarting(false); }} />;
  const shared = { connections, onConnections: setConnections, office, texts: t, saveFailed, onLook: change };
  return ready
    ? <Home {...shared} look={{ language, theme, notifications }} version={info.version} />
    : <FirstRun {...shared} language={language} onDone={() => { setReady(true); }} />;
}
