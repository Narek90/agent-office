import { languageNames, languages, type Language, type Texts } from '../shared/texts';
import { LogoMark } from './Logo';

interface HomeProps {
  texts: Texts;
  version: string;
  language: Language;
  saveFailed: boolean;
  onLanguage: (language: Language) => void;
}

export function Home({ texts, version, language, saveFailed, onLanguage }: HomeProps) {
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
        <h1>{texts.home.title}</h1>
        <p className="lead">{texts.home.text}</p>
        <p className="note">{texts.home.trayHint}</p>
        {saveFailed && <p className="error" role="alert">{texts.saveFailed}</p>}
      </main>
    </div>
  );
}
