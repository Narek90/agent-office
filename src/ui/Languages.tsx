import { languageNames, languages, type Language, type Texts } from '../shared/texts';

export interface LanguageProps { language: Language; onLanguage: (language: Language) => void }

/** Each language is written in itself, so that it can be found from any other. */
export function Languages({ language, onLanguage, texts, className, option }: LanguageProps & { texts: Texts; className: string; option: string }) {
  return (
    <fieldset className={className}>
      <legend>{texts.language}</legend>
      {languages.map((code) => (
        <label key={code} className={option} lang={code}>
          <input type="radio" name="language" checked={code === language} onChange={() => { onLanguage(code); }} />
          <span>{languageNames[code]}</span>
        </label>
      ))}
    </fieldset>
  );
}
