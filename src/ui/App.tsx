import { useEffect, useState } from 'react';
import type { AppInfo } from '../shared/api';
import type { ConnectionView } from '../shared/connections';
import type { OfficeView } from '../shared/office';
import { texts, type Language } from '../shared/texts';
import { Home } from './Home';
import { StartScreen } from './StartScreen';
import { useOffice } from './useOffice';

interface AppProps { info: AppInfo; connections: ConnectionView[]; office: OfficeView }

export function App({ info, connections, office: atStart }: AppProps) {
  const [starting, setStarting] = useState(true);
  const [language, setLanguage] = useState(info.language);
  const [saveFailed, setSaveFailed] = useState(false);
  const office = useOffice(atStart);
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
    <Home connections={connections} office={office} texts={t} version={info.version} language={language} saveFailed={saveFailed} onLanguage={changeLanguage} />
  );
}
