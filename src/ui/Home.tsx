import { languageNames, languages, type Language, type Texts } from '../shared/texts';
import type { ConnectionView } from '../shared/connections';
import { Connections } from './Connections';
import { LogoMark } from './Logo';

interface HomeProps {
  connections: ConnectionView[];
  texts: Texts;
  version: string;
  language: Language;
  saveFailed: boolean;
  onLanguage: (language: Language) => void;
}

export function Home({ connections, texts, version, language, saveFailed, onLanguage }: HomeProps) {
  return (
    <div className="home">
      <aside className="side">
        <div className="brand">
          <LogoMark className="brand-mark" />
          <span className="wordmark brand-name">{texts.appName}</span>
        </div>
        <fieldset className="languages">
          <legend>{texts.language}</legend>
          {languages.map((code) => (
            <label key={code} className="language" lang={code}>
              <input type="radio" name="language" checked={code === language} onChange={() => { onLanguage(code); }} />
              {languageNames[code]}
            </label>
          ))}
        </fieldset>
        <p className="version">{texts.home.version} {version}</p>
      </aside>
      <main className="content">
        {saveFailed && <p className="error" role="alert">{texts.saveFailed}</p>}
        <Connections initial={connections} texts={texts} language={language} />
        <p className="note">{texts.home.trayHint}</p>
      </main>
    </div>
  );
}
