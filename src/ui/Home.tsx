import { useEffect, useState } from 'react';
import type { ConnectionView } from '../shared/connections';
import { everything } from '../shared/history';
import type { OfficeView } from '../shared/office';
import { fill, type Texts } from '../shared/texts';
import { GiveTask } from './GiveTask';
import { GiveTeam } from './GiveTeam';
import { UpdateCard } from './About';
import { HireForm } from './HireForm';
import { HistoryScreen } from './HistoryScreen';
import { Icon } from './Icon';
import { LogoMark } from './Logo';
import { TodayCard } from './Money';
import { OfficeScreen } from './OfficeScreen';
import { sections, type Page, type ScreenProps, type Section } from './parts';
import { ProjectsScreen } from './ProjectsScreen';
import { SettingsScreen, type Look } from './SettingsScreen';
import { TaskScreen } from './TaskScreen';
import { TeamScreen } from './TeamScreen';
import { useUpdate } from './useOffice';

interface HomeProps {
  connections: ConnectionView[];
  onConnections: (connections: ConnectionView[]) => void;
  office: OfficeView;
  texts: Texts;
  look: Look;
  onLook: (changes: Partial<Look>) => void;
  saveFailed: boolean;
  version: string;
}

const isSection = (name: Page['name']): name is Section => (sections as readonly string[]).includes(name);

export function Home({ connections, onConnections, office, texts, look, onLook, saveFailed, version }: HomeProps) {
  // Without a model nothing else can be done.
  const [{ page, section }, setPlace] = useState<{ page: Page; section: Section }>(() => {
    const name = connections.length === 0 ? 'settings' : 'office';
    return { page: { name }, section: name };
  });
  // Here, so that the filters are the same after a look at one of the tasks.
  const [filter, setFilter] = useState(everything);
  const go = (wanted: Page): void => {
    const next: Page = wanted.name === 'hire' && connections.length === 0 ? { name: 'settings' } : wanted;
    setPlace((before) => ({ page: next, section: isSection(next.name) ? next.name : before.section }));
  };
  useEffect(() => window.office.onOpenTask((taskId) => { setPlace({ page: { name: 'task', taskId }, section: 'office' }); }), []);

  const update = useUpdate();
  const waiting = office.tasks.filter(({ questions }) => questions.length > 0).length;
  const props: ScreenProps = { office, texts, language: look.language, go, from: section };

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
        {update.kind === 'ready' && page.name !== 'settings' && <UpdateCard version={update.version} texts={texts} onOpen={() => { go({ name: 'settings' }); }} />}
        <TodayCard {...props} />
        <p className="version">{texts.home.version} {version}</p>
      </aside>
      <main className="content" key={JSON.stringify(page)}>
        {saveFailed && <p className="error" role="alert">{texts.saveFailed}</p>}
        {page.name === 'office' && <OfficeScreen {...props} />}
        {page.name === 'projects' && <ProjectsScreen {...props} />}
        {page.name === 'history' && <HistoryScreen {...props} filter={filter} onFilter={setFilter} />}
        {page.name === 'hire' && <HireForm {...props} connections={connections} worker={office.workers.find(({ id }) => id === page.workerId) ?? null} />}
        {page.name === 'give' && <GiveTask {...props} workerId={page.workerId} projectId={page.projectId} />}
        {page.name === 'give-team' && <GiveTeam {...props} connections={connections} />}
        {page.name === 'team' && <TeamScreen {...props} teamId={page.teamId} />}
        {page.name === 'task' && <TaskScreen {...props} taskId={page.taskId} />}
        {page.name === 'settings' && <SettingsScreen {...{ connections, onConnections, office, texts, look, onLook, update, version }} />}
      </main>
    </div>
  );
}
