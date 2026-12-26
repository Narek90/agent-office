import { isActive, isEnded } from '../shared/office';
import { spentWords } from '../shared/money';
import { sum, tokensOf } from '../shared/spending';
import { fill } from '../shared/texts';
import { spentToday } from './Money';
import { Avatar, Heading, ProblemLine, StateMark, StopButton, Sure, taskLine, timeOf, whoAndWhere, type ScreenProps } from './parts';
import { useAction } from './useOffice';

export function ProjectsScreen({ office, texts, language, go }: ScreenProps) {
  const t = texts.projects;
  const { problem, run } = useAction();
  const projects = office.projects.filter(({ removed }) => !removed);
  const add = <button type="button" className="main-button" onClick={() => { run(() => window.office.addProject()); }}>{t.add}</button>;
  return (
    <>
      <Heading title={t.title} lead={t.lead}>{projects.length > 0 && add}</Heading>
      <ProblemLine problem={problem} texts={texts} />
      {projects.length === 0 && (
        <section className="card empty"><h2>{t.empty.title}</h2><p>{t.empty.text}</p><div className="actions">{add}</div></section>
      )}
      <div className="projects">
        {projects.map((project) => {
          const tasks = office.tasks.filter(({ projectId }) => projectId === project.id);
          const active = tasks.filter(isActive);
          const spent = sum(tasks.flatMap((task) => task.spent));
          const today = spentToday(office, ({ projectId }) => projectId === project.id);
          const queued = tasks.filter(({ state }) => state === 'queued').reverse();
          const last = tasks.filter(isEnded).sort((a, b) => (b.endedAt ?? '').localeCompare(a.endedAt ?? ''))[0];
          const lastPlace = last && whoAndWhere(last, office);
          const row = (task: (typeof tasks)[number], withState: boolean) => {
            const place = whoAndWhere(task, office);
            return place && (
              <li key={task.id}>
                <Avatar worker={place.worker} workers={office.workers} />
                <span>
                  {withState && <StateMark state={task.state} texts={texts} />}
                  <button type="button" className="link" onClick={() => { go({ name: 'task', taskId: task.id }); }}>{task.title}</button>
                  <small>{[place.worker.name, taskLine(task, office, texts)].filter(Boolean).join('. ')}</small>
                </span>
                <StopButton task={task} texts={texts} onStop={(id) => { run(() => window.office.stopTask(id)); }} />
              </li>
            );
          };
          return (
            <article key={project.id} className="card" aria-label={project.name}>
              <header>
                <h2>{project.name}</h2>
                <p className="hint path">{project.path}</p>
              </header>
              {active.length > 0 && <ul className="rows">{active.map((task) => row(task, true))}</ul>}
              {queued.length > 0 && <section className="queue"><h3>{fill(t.queue, { count: String(queued.length) })}</h3><p className="hint">{t.queueHint}</p><ul className="rows">{queued.map((task) => row(task, false))}</ul></section>}
              {active.length + queued.length === 0 && (
                <p>{last ? <>{t.last} <button type="button" className="link" onClick={() => { go({ name: 'task', taskId: last.id }); }}>{last.title}</button><br />
                  <small className="hint">{[lastPlace?.worker.name, texts.task.states[last.state], timeOf(last.endedAt ?? last.createdAt, language)].filter(Boolean).join(', ')}</small></> : t.noTasks}</p>
              )}
              {tokensOf(spent) > 0 && <p className="hint">{spent.unpriced && spent.cost === 0 ? texts.spending.totalUnknown : fill(texts.spending.total, { money: spentWords(spent, texts, language), today: spentWords(today, texts, language) })}</p>}
              <div className="actions">
                {office.workers.some(({ fired }) => !fired) && (
                  <button type="button" className="button" onClick={() => { go({ name: 'give', workerId: null, projectId: project.id }); }}>{texts.office.give}</button>
                )}
                <Sure label={t.remove} question={t.removeSure} yes={t.removeYes} texts={texts} onYes={() => { run(() => window.office.removeProject(project.id)); }} />
              </div>
            </article>
          );
        })}
      </div>
    </>
  );
}
