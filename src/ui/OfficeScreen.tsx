import { useState } from 'react';
import { isActive, isEnded, isInterrupted, type TaskView, type Worker } from '../shared/office';
import { fill } from '../shared/texts';
import { spentWords } from '../shared/money';
import { limitState, sum, tokensOf } from '../shared/spending';
import { Icon } from './Icon';
import { MoneyNote, spentToday } from './Money';
import { Avatar, Heading, jobOf, ProblemLine, StateMark, StopButton, Sure, taskLine, timeOf, whoAndWhere, type ScreenProps } from './parts';
import { QuestionCard } from './QuestionCard';
import { placesOf } from '../shared/structure';
import { Structure } from './Structure';
import { TeamWorks } from './TeamScreen';
import { useAction } from './useOffice';

const recent = 5;

export function OfficeScreen({ office, texts, language, go, from }: ScreenProps) {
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
  const card = (task: TaskView) => <TaskCard key={task.id} {...{ task, office, texts, language, go, from }} stop={(id) => { run(() => window.office.stopTask(id)); }} />;

  return (
    <>
      <Heading title={texts.nav.office} lead={fill(t.summary, { active: String(tasks.filter(isActive).length), queued: String(queued.length) })}>
        <button type="button" className="button" onClick={() => { go({ name: 'hire', workerId: null }); }}>{t.hire}</button>
        {team.length > 1 && <button type="button" className="button" onClick={() => { go({ name: 'give-team' }); }}>{texts.teamWork.open}</button>}
        {team.length > 0 && <button type="button" className="main-button" onClick={() => { go({ name: 'give', workerId: null, projectId: null }); }}>{t.give}</button>}
      </Heading>
      <MoneyNote {...{ office, texts, language, go }} />
      <ProblemLine problem={problem} texts={texts} />
      {team.length === 0 && (
        <section className="card empty">
          <h2>{t.noWorkers.title}</h2>
          <p>{t.noWorkers.text}</p>
        </section>
      )}
      {interrupted.length > 0 && (
        <section className="card interrupted">
          <h2>{fill(t.interrupted.title, { count: String(interrupted.length) })}</h2>
          <p>{t.interrupted.text}</p>
          <div className="actions"><button type="button" className="main-button" onClick={() => { run(() => window.office.continueInterrupted()); }}>{t.interrupted.button}</button></div>
        </section>
      )}
      <TeamWorks {...{ office, texts, language, go, from }} />
      {waiting.length > 0 && (
        <section className="column">
          <h2 className="column-title state-waiting"><Icon name="waiting" />{t.columns.waiting}</h2>
          <div className="question-list">
            {waiting.flatMap((task) => task.questions.map((question) => <QuestionCard key={question.id} {...{ task, question, office, texts, go }} />))}
          </div>
        </section>
      )}
      {tasks.length === 0 ? team.length > 0 && (
        <section className="card empty">
          <h2>{t.noTasks.title}</h2>
          <p>{t.noTasks.text}</p>
          <div className="actions"><button type="button" className="button" onClick={() => { go({ name: 'give', workerId: null, projectId: null }); }}>{t.give}</button></div>
        </section>
      ) : (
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
      <Team {...{ office, texts, language, go, from }} />
    </>
  );
}

function TaskCard({ task, office, texts, language, go, stop }: ScreenProps & { task: TaskView; stop: (id: string) => void }) {
  const place = whoAndWhere(task, office);
  if (!place) return null;
  const line = taskLine(task, office, texts);
  const spent = sum(task.spent);
  const partOf = office.teams.find(({ id }) => id === task.teamId);
  return (
    <article className="task-card">
      <p className="who"><Avatar worker={place.worker} workers={office.workers} /><b>{place.worker.name}</b>
        {!isEnded(task) && <StopButton task={task} texts={texts} onStop={stop} />}</p>
      <h3><button type="button" onClick={() => { go({ name: 'task', taskId: task.id }); }}>{task.title}</button></h3>
      {(task.state === 'stopped' || task.state === 'error' || task.state === 'starting') && <StateMark state={task.state} texts={texts} />}
      {line && <p className="task-line">{line}</p>}
      {partOf && <p className="hint">{fill(texts.teamWork.partOf, { title: partOf.title })}</p>}
      {isActive(task) && limitState(task.portion, office.spendingLimits.taskTokens) === 'near' && <p className="warning-note">{texts.spending.taskNear}</p>}
      <p className="hint">{place.project.name}<br />{timeOf(task.endedAt ?? task.startedAt ?? task.createdAt, language)}{tokensOf(spent) > 0 && `, ${spentWords(spent, texts, language)}`}</p>
    </article>
  );
}

function Team({ office, texts, language, go }: ScreenProps) {
  const t = texts.office;
  const { workers, tasks } = office;
  const { problem, run } = useAction();
  const team = workers.filter(({ fired }) => !fired);
  const fired = workers.filter((worker) => worker.fired);
  const jobs = (worker: Worker): TaskView[] => tasks.filter((task) => task.workerId === worker.id && !isEnded(task));
  return (
    <section className="card">
      <h2>{t.team}</h2>
      <ProblemLine problem={problem} texts={texts} />
      <ul className="team">
        {team.map((worker) => {
          const open = jobs(worker);
          const active = open.filter(isActive);
          const manager = workers.find(({ id }) => id === worker.managerId);
          const today = spentToday(office, ({ workerId }) => workerId === worker.id);
          return (
          <li key={worker.id} aria-label={worker.name}>
            <Avatar worker={worker} workers={workers} large />
            <h3>{worker.name}</h3>
            <p className="hint">{jobOf(worker, texts)}<br />{texts.modes[worker.mode].name}{manager && <><br />{fill(texts.structure.under, { name: manager.name })}</>}</p>
            <p><b>{open.length > 0 ? fill(texts.give.jobs, { count: String(open.length) }) : texts.give.noJobs}</b></p>
            <p className="hint">{tokensOf(today) === 0 ? texts.spending.notToday : today.unpriced && today.cost === 0 ? texts.spending.todayUnknown : fill(texts.spending.todayBy, { money: spentWords(today, texts, language) })}</p>
            {active.map((task) => (
              <p key={task.id} className="now">
                <button type="button" className="link" onClick={() => { go({ name: 'task', taskId: task.id }); }}>{task.title}</button>
                <small>{taskLine(task, office, texts) || texts.task.states[task.state]}</small>
              </p>
            ))}
            <button type="button" className="button" onClick={() => { go({ name: 'give', workerId: worker.id, projectId: null }); }}>{t.give}</button>
            <button type="button" className="link" onClick={() => { go({ name: 'hire', workerId: worker.id }); }}>{t.change}</button>
            <Sure label={t.fire} question={t.fireSure} yes={t.fireYes} texts={texts} onYes={() => { run(() => window.office.fireWorker(worker.id)); }} />
          </li>
          );
        })}
      </ul>
      {team.some(({ managerId }) => managerId) && (
        <details>
          <summary>{texts.structure.title}</summary>
          <Structure places={placesOf(workers)} workers={workers} texts={texts} />
        </details>
      )}
      {fired.length > 0 && (
        <details>
          <summary>{fill(t.fired, { count: String(fired.length) })}</summary>
          <ul className="rows">
            {fired.map((worker) => (
              <li key={worker.id}>
                <Avatar worker={worker} workers={workers} />
                <span><b>{worker.name}</b><small>{jobOf(worker, texts)}</small></span>
                <button type="button" className="button" onClick={() => { run(() => window.office.returnWorker(worker.id)); }}>{t.takeBack}</button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
