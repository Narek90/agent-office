import { useState } from 'react';
import type { ConnectionView } from '../shared/connections';
import { MAX_LIMIT, type OfficeView } from '../shared/office';
import { fill, languageNames, languages, type Language, type Texts } from '../shared/texts';
import { Connections } from './Connections';
import { GiveTask } from './GiveTask';
import { HireForm } from './HireForm';
import { Icon } from './Icon';
import { LogoMark } from './Logo';
import { OfficeScreen } from './OfficeScreen';
import { type Page, type ScreenProps } from './parts';
import { ProjectsScreen } from './ProjectsScreen';
import { TaskScreen } from './TaskScreen';

interface HomeProps {
  connections: ConnectionView[];
  office: OfficeView;
  texts: Texts;
  version: string;
  language: Language;
  saveFailed: boolean;
  onLanguage: (language: Language) => void;
}

const sections = ['office', 'projects', 'settings'] as const;

export function Home({ connections: atStart, office, texts, version, language, saveFailed, onLanguage }: HomeProps) {
  const [connections, setConnections] = useState(atStart);
  // Without a model nothing else can be done.
  const [page, setPage] = useState<Page>({ name: atStart.length === 0 ? 'settings' : 'office' });
  const go = (next: Page): void => { setPage(next.name === 'hire' && connections.length === 0 ? { name: 'settings' } : next); };
  const section = page.name === 'projects' || page.name === 'settings' ? page.name : 'office';
  const waiting = office.tasks.filter(({ questions }) => questions.length > 0).length;
  const props: ScreenProps = { office, texts, language, go };

  return (
    <div className="home">
      <aside className="side">
        <div className="brand">
          <LogoMark className="brand-mark" />
          <span className="wordmark brand-name">{texts.appName}</span>
        </div>
        <nav className="nav">
          {sections.map((name) => (
            <button key={name} type="button" aria-current={name === section ? 'page' : undefined} onClick={() => { go({ name }); }}>
              <Icon name={name} />{texts.nav[name]}
              {name === 'office' && waiting > 0 && <span className="badge" title={fill(texts.nav.waiting, { count: String(waiting) })}>{waiting}</span>}
            </button>
          ))}
        </nav>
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
      <main className={page.name === 'settings' ? 'content content-narrow' : 'content'} key={JSON.stringify(page)}>
        {saveFailed && <p className="error" role="alert">{texts.saveFailed}</p>}
        {page.name === 'office' && <OfficeScreen {...props} />}
        {page.name === 'projects' && <ProjectsScreen {...props} />}
        {page.name === 'hire' && <HireForm {...props} connections={connections} worker={office.workers.find(({ id }) => id === page.workerId) ?? null} />}
        {page.name === 'give' && <GiveTask {...props} workerId={page.workerId} projectId={page.projectId} />}
        {page.name === 'task' && <TaskScreen {...props} taskId={page.taskId} />}
        {page.name === 'settings' && (
          <>
            {connections.length > 0 && office.workers.length === 0 && (
              <section className="card next-step">
                <h2>{texts.office.noWorkers.title}</h2>
                <p>{texts.office.noWorkers.text}</p>
                <div className="actions"><button type="button" className="main-button" onClick={() => { go({ name: 'hire', workerId: null }); }}>{texts.office.hire}</button></div>
              </section>
            )}
            <Connections connections={connections} onChange={setConnections} texts={texts} language={language} />
            {connections.length > 0 && <LimitCard office={office} texts={texts} />}
            <p className="note">{texts.home.trayHint}</p>
          </>
        )}
      </main>
    </div>
  );
}

function LimitCard({ office, texts }: { office: OfficeView; texts: Texts }) {
  const t = texts.settings;
  const [failed, setFailed] = useState(false);
  return (
    <section className="card">
      <div className="field">
        <label htmlFor="limit">{t.limit}</label>
        <select id="limit" className="short" value={office.limit} aria-describedby="limit-hint"
          onChange={(event) => { window.office.setLimit(Number(event.target.value)).then(() => { setFailed(false); }, () => { setFailed(true); }); }}>
          {Array.from({ length: MAX_LIMIT }, (_, index) => <option key={index} value={index + 1}>{index + 1}</option>)}
        </select>
        <p className="hint" id="limit-hint">{t.limitHint}</p>
        {failed && <p className="error" role="alert">{texts.officeProblems['not-saved']}</p>}
      </div>
    </section>
  );
}
