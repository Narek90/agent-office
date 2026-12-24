import { useEffect, useState } from 'react';
import type { AppInfo } from '../shared/api';
import type { ConnectionView } from '../shared/connections';
import { texts, type Language } from '../shared/texts';
import { Home } from './Home';
import { StartScreen } from './StartScreen';

export function App({ info, connections }: { info: AppInfo; connections: ConnectionView[] }) {
  const [starting, setStarting] = useState(true);
  const [language, setLanguage] = useState(info.language);
  const [saveFailed, setSaveFailed] = useState(false);
  const t = texts[language];

  useEffect(() => {
    document.documentElement.lang = language;
    document.title = texts[language].appName;
  }, [language]);

  const changeLanguage = (next: Language): void => {
    setLanguage(next);
    window.office.setLanguage(next).then(
      () => { setSaveFailed(false); },
      () => { setSaveFailed(true); },
    );
  };

  if (starting) return <StartScreen texts={t} onDone={() => { setStarting(false); }} />;
  return (
    <Home connections={connections} texts={t} version={info.version} language={language} saveFailed={saveFailed} onLanguage={changeLanguage} />
  );
}
