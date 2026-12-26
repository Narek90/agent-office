import { useState } from 'react';
import { isEnded } from '../shared/office';
import { dollars, spentWords, whole } from '../shared/money';
import { fill } from '../shared/texts';
import { spentToday } from './Money';
import { Avatar, BackLink, Heading, ProblemLine, type ScreenProps } from './parts';
import { useAction, useDraft } from './useOffice';

interface GiveTaskProps extends ScreenProps { workerId: string | null; projectId: string | null }

export function GiveTask({ office, texts, language, go, from, workerId, projectId }: GiveTaskProps) {
  const t = texts.give;
  const workers = office.workers.filter(({ fired }) => !fired);
  const projects = office.projects.filter(({ removed }) => !removed);
  const [chosenWorker, setWorker] = useState(workerId ?? workers[0]?.id ?? '');
  const [chosen, setChosen] = useState<string[]>(projectId ? [projectId] : projects.length === 1 ? projects.map(({ id }) => id) : []);
  const [text, setText] = useDraft('give');
  const { busy, problem, run } = useAction();
  const adding = useAction();
  const { dayMoney, taskTokens } = office.spendingLimits;
  const open = office.tasks.filter((task) => !isEnded(task));
  // A folder could have been removed while the form was open.
  const projectIds = projects.map(({ id }) => id).filter((id) => chosen.includes(id));

  const busyWith = (id: string): string => {
    const names = new Set(open.filter((task) => task.projectId === id).map((task) => office.workers.find((worker) => worker.id === task.workerId)?.name));
    return names.size > 0 ? fill(t.busy, { name: [...names].join(', ') }) : t.free;
  };

  return (
    <form className="form" noValidate onSubmit={(event) => {
      event.preventDefault();
      run(() => window.office.giveTask({ workerId: chosenWorker, projectIds, text }), () => { setText(''); go({ name: 'office' }); });
    }}>
      <BackLink texts={texts} go={go} from={from} />
      <Heading title={t.title} />
      <div className="with-side">
        <div className="fields">
          <fieldset className="options options-people">
            <legend>{t.who}</legend>
            {workers.map((worker) => {
              const jobs = open.filter((task) => task.workerId === worker.id).length;
              return (
                <label key={worker.id} className="option option-person">
                  <input type="radio" name="worker" checked={worker.id === chosenWorker} onChange={() => { setWorker(worker.id); }} />
                  <Avatar worker={worker} workers={office.workers} />
                  <span><b>{worker.name}</b><small>{texts.roles[worker.role].name}</small><small>{jobs > 0 ? fill(t.jobs, { count: String(jobs) }) : t.noJobs}</small></span>
                </label>
              );
            })}
          </fieldset>
          <div className="field">
            <label htmlFor="task-text">{t.what}</label>
            <textarea id="task-text" rows={6} maxLength={20_000} value={text} aria-invalid={problem === 'task-text'} aria-describedby="task-hint" onChange={(event) => { setText(event.target.value); }} />
            <p className="hint" id="task-hint">{t.whatHint}</p>
          </div>
          <fieldset className="options">
            <legend>{t.where}</legend>
            <p className="hint whole">{projects.length > 0 ? t.whereHint : t.noFolders}</p>
            {projects.map((project) => (
              <label key={project.id} className="option">
                <input type="checkbox" checked={chosen.includes(project.id)}
                  onChange={(event) => { setChosen(event.target.checked ? [...chosen, project.id] : chosen.filter((id) => id !== project.id)); }} />
                <span><b>{project.name}</b><small>{busyWith(project.id)}</small></span>
              </label>
            ))}
          </fieldset>
          <ProblemLine problem={adding.problem} texts={texts} />
          <div className="actions">
            <button type="button" className="button" onClick={() => { adding.run(() => window.office.addProject(), (id) => { setChosen((before) => [...before, id]); }); }}>{texts.projects.add}</button>
          </div>
        </div>
        <aside className="card">
          <h2>{fill(t.count, { count: String(projectIds.length) })}</h2>
          <p>{t.rule}</p>
          <p className="hint">{fill(t.limit, { limit: String(office.limit) })}</p>
          <p className="hint">{dayMoney === null ? t.noDayLimit : fill(t.dayLimit, { money: dollars(dayMoney, language), spent: spentWords(spentToday(office), texts, language) })}</p>
          {taskTokens !== null && <p className="hint">{fill(t.taskLimit, { tokens: whole(taskTokens, language) })}</p>}
          <ProblemLine problem={problem} texts={texts} />
          <button type="submit" className="main-button" aria-disabled={busy}>{t.submit}</button>
        </aside>
      </div>
    </form>
  );
}
