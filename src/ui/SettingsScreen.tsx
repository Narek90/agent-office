import { useId, useState, type ReactNode } from 'react';
import type { AppInfo } from '../shared/api';
import type { ConnectionView } from '../shared/connections';
import { MAX_LIMIT, type OfficeView } from '../shared/office';
import { newsKinds, themes } from '../shared/settings';
import type { Texts } from '../shared/texts';
import { Connections } from './Connections';
import { Languages } from './Languages';
import { Heading } from './parts';

export type Look = Pick<AppInfo, 'language' | 'theme' | 'notifications'>;

interface SettingsProps {
  connections: ConnectionView[];
  onConnections: (connections: ConnectionView[]) => void;
  office: OfficeView;
  texts: Texts;
  look: Look;
  onLook: (changes: Partial<Look>) => void;
}

export function SettingsScreen({ connections, onConnections, office, texts, look, onLook }: SettingsProps) {
  const t = texts.settings;
  const { language, theme, notifications } = look;
  return (
    <>
      <Heading title={t.title} lead={t.lead} />
      <Part title={texts.connections.title} lead={texts.connections.lead}>
        <Connections connections={connections} onChange={onConnections} texts={texts} language={language} />
      </Part>
      <Part title={t.limits} lead={t.limitsLead}><LimitCard office={office} texts={texts} /></Part>
      <Part title={t.news} lead={t.newsLead}>
        <div className="card">
          {newsKinds.map((kind) => (
            <label key={kind} className="check">
              <input type="checkbox" checked={notifications[kind]} onChange={(event) => { onLook({ notifications: { ...notifications, [kind]: event.target.checked } }); }} />
              <span><b>{t.newsKinds[kind].name}</b><small>{t.newsKinds[kind].text}</small></span>
            </label>
          ))}
        </div>
      </Part>
      <Part title={t.look} lead={t.lookLead}>
        <div className="card">
          <Languages texts={texts} language={language} onLanguage={(next) => { onLook({ language: next }); }} className="options options-small options-plain" option="option" />
          <fieldset className="options options-small options-plain">
            <legend>{t.theme}</legend>
            {themes.map((code) => (
              <label key={code} className="option">
                <input type="radio" name="theme" checked={code === theme} onChange={() => { onLook({ theme: code }); }} />
                <span>{t.themes[code]}</span>
              </label>
            ))}
          </fieldset>
        </div>
      </Part>
      <p className="note">{texts.home.trayHint}</p>
    </>
  );
}

function Part({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="part" aria-labelledby={id}>
      <header><h2 id={id}>{title}</h2><p className="hint">{lead}</p></header>
      <div className="part-body">{children}</div>
    </section>
  );
}

function LimitCard({ office, texts }: { office: OfficeView; texts: Texts }) {
  const t = texts.settings;
  const [failed, setFailed] = useState(false);
  return (
    <div className="card">
      <div className="field">
        <label htmlFor="limit">{t.limit}</label>
        <select id="limit" className="short" value={office.limit} aria-describedby="limit-hint"
          onChange={(event) => { window.office.setLimit(Number(event.target.value)).then(() => { setFailed(false); }, () => { setFailed(true); }); }}>
          {Array.from({ length: MAX_LIMIT }, (_, index) => <option key={index} value={index + 1}>{index + 1}</option>)}
        </select>
        <p className="hint" id="limit-hint">{t.limitHint}</p>
        {failed && <p className="error" role="alert">{texts.officeProblems['not-saved']}</p>}
      </div>
    </div>
  );
}
