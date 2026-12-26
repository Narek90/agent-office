import { useId, type ReactNode } from 'react';
import type { AppInfo } from '../shared/api';
import type { ConnectionView } from '../shared/connections';
import type { OfficeView } from '../shared/office';
import { newsKinds, themes } from '../shared/settings';
import type { Texts } from '../shared/texts';
import type { UpdateState } from '../shared/updates';
import { About } from './About';
import { Connections } from './Connections';
import { Languages } from './Languages';
import { Limits } from './Limits';
import { Heading } from './parts';

export type Look = Pick<AppInfo, 'language' | 'theme' | 'notifications'>;

interface SettingsProps {
  connections: ConnectionView[];
  onConnections: (connections: ConnectionView[]) => void;
  office: OfficeView;
  texts: Texts;
  look: Look;
  onLook: (changes: Partial<Look>) => void;
  update: UpdateState;
  version: string;
}

export function SettingsScreen({ connections, onConnections, office, texts, look, onLook, update, version }: SettingsProps) {
  const t = texts.settings;
  const { language, theme, notifications } = look;
  return (
    <>
      <Heading title={t.title} lead={t.lead} />
      <Part title={texts.connections.title} lead={texts.connections.lead}>
        <Connections connections={connections} onChange={onConnections} texts={texts} language={language} />
      </Part>
      <Part title={t.limits} lead={t.limitsLead}><Limits {...{ office, connections, texts, language }} /></Part>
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
      <Part title={texts.about.title} lead={texts.about.lead}><About {...{ office, texts, update, version }} /></Part>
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
