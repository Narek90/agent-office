import { useState } from 'react';
import { isActive, isEnded, isInterrupted, type TaskView, type Worker } from '../shared/office';
import { fill } from '../shared/texts';
import { Icon } from './Icon';
import { Avatar, Heading, ProblemLine, StateMark, Sure, taskLine, timeOf, whoAndWhere, type ScreenProps } from './parts';
import { QuestionCard } from './QuestionCard';
import { useAction } from './useOffice';

const recent = 5;

export function OfficeScreen({ office, texts, language, go }: ScreenProps) {
  const t = texts.office;
  const { tasks, workers } = office;
  const [all, setAll] = useState(false);
  const { problem, run } = useAction();
  const team = workers.filter(({ fired }) => !fired);
  const waiting = tasks.filter(({ questions }) => questions.length > 0);
  const working = tasks.filter((task) => isActive(task) && task.questions.length === 0);
  // The one that starts first is on top.
  const queued = tasks.filter(({ state }) => state === 'queued').reverse();
  const ended = tasks.filter(isEnded).sort((a, b) => (b.endedAt ?? '').localeCompare(a.endedAt ?? ''));
  const interrupted = tasks.filter(isInterrupted);
  const card = (task: TaskView) => <TaskCard key={task.id} {...{ task, office, texts, language, go }} />;

  if (workers.length === 0) {
    return (
      <>
        <Heading title={texts.nav.office} />
        <section className="card empty">
          <h2>{t.noWorkers.title}</h2>
          <p>{t.noWorkers.text}</p>
          <div className="actions"><button type="button" className="main-button" onClick={() => { go({ name: 'hire', workerId: null }); }}>{t.hire}</button></div>
        </section>
      </>
    );
  }
  return (
    <>
      <Heading title={texts.nav.office} lead={fill(t.summary, { active: String(tasks.filter(isActive).length), queued: String(queued.length) })}>
        <button type="button" className="button" onClick={() => { go({ name: 'hire', workerId: null }); }}>{t.hire}</button>
        {team.length > 0 && <button type="button" className="main-button" onClick={() => { go({ name: 'give', workerId: null, projectId: null }); }}>{t.give}</button>}
      </Heading>
      <ProblemLine problem={problem} texts={texts} />
      {interrupted.length > 0 && (
        <section className="card interrupted">
          <h2>{fill(t.interrupted.title, { count: String(interrupted.length) })}</h2>
          <p>{t.interrupted.text}</p>
          <div className="actions"><button type="button" className="main-button" onClick={() => { run(() => window.office.continueInterrupted()); }}>{t.interrupted.button}</button></div>
        </section>
      )}
      {waiting.length > 0 && (
        <section className="column">
          <h2 className="column-title state-waiting"><Icon name="waiting" />{t.columns.waiting}</h2>
          <div className="question-list">
            {waiting.flatMap((task) => task.questions.map((question) => <QuestionCard key={question.id} {...{ task, question, office, texts, go }} />))}
          </div>
        </section>
      )}
      {tasks.length === 0 ? <p className="lead">{t.noTasks}</p> : (
        <div className="columns">
          <section className="column">
            <h2 className="column-title state-working"><Icon name="working" />{t.columns.working}<span>{working.length}</span></h2>
            {working.map(card)}
          </section>
          <section className="column">
            <h2 className="column-title"><Icon name="queued" />{t.columns.queued}<span>{queued.length}</span></h2>
            {queued.map(card)}
          </section>
          <section className="column">
            <h2 className="column-title state-done"><Icon name="done" />{t.columns.ended}<span>{ended.length}</span></h2>
            {(all ? ended : ended.slice(0, recent)).map(card)}
            {!all && ended.length > recent && <button type="button" className="link" onClick={() => { setAll(true); }}>{fill(t.older, { count: String(ended.length) })}</button>}
          </section>
        </div>
      )}
      <Team {...{ office, texts, language, go }} />
    </>
  );
}

function TaskCard({ task, office, texts, language, go }: ScreenProps & { task: TaskView }) {
  const place = whoAndWhere(task, office);
  if (!place) return null;
  const line = taskLine(task, office, texts);
  return (
    <article className="task-card">
      <p className="who"><Avatar worker={place.worker} workers={office.workers} /><b>{place.worker.name}</b></p>
      <h3><button type="button" onClick={() => { go({ name: 'task', taskId: task.id }); }}>{task.title}</button></h3>
      {(task.state === 'stopped' || task.state === 'error' || task.state === 'starting') && <StateMark state={task.state} texts={texts} />}
      {line && <p className="task-line">{line}</p>}
      <p className="hint">{place.project.name}<br />{timeOf(task.endedAt ?? task.startedAt ?? task.createdAt, language)}</p>
    </article>
  );
}

function Team({ office, texts, go }: ScreenProps) {
  const t = texts.office;
  const { workers, tasks } = office;
  const { problem, run } = useAction();
  const team = workers.filter(({ fired }) => !fired);
  const fired = workers.filter((worker) => worker.fired);
  const jobs = (worker: Worker): number => tasks.filter((task) => task.workerId === worker.id && !isEnded(task)).length;
  return (
    <section className="card">
      <h2>{t.team}</h2>
      <ProblemLine problem={problem} texts={texts} />
      <ul className="team">
        {team.map((worker) => (
          <li key={worker.id} aria-label={worker.name}>
            <Avatar worker={worker} workers={workers} large />
            <h3>{worker.name}</h3>
            <p className="hint">{texts.roles[worker.role].name}<br />{texts.modes[worker.mode].name}</p>
            <p><b>{jobs(worker) > 0 ? fill(texts.give.jobs, { count: String(jobs(worker)) }) : texts.give.noJobs}</b></p>
            <button type="button" className="button" onClick={() => { go({ name: 'give', workerId: worker.id, projectId: null }); }}>{t.give}</button>
            <button type="button" className="link" onClick={() => { go({ name: 'hire', workerId: worker.id }); }}>{t.change}</button>
            <Sure label={t.fire} question={t.fireSure} yes={t.fireYes} texts={texts} onYes={() => { run(() => window.office.fireWorker(worker.id)); }} />
          </li>
        ))}
      </ul>
      {fired.length > 0 && (
        <details>
          <summary>{fill(t.fired, { count: String(fired.length) })}</summary>
          <ul className="rows">
            {fired.map((worker) => (
              <li key={worker.id}>
                <Avatar worker={worker} workers={workers} />
                <span><b>{worker.name}</b><small>{texts.roles[worker.role].name}</small></span>
                <button type="button" className="button" onClick={() => { run(() => window.office.returnWorker(worker.id)); }}>{t.takeBack}</button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
