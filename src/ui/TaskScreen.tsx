import { useEffect, useState } from 'react';
import { isEnded, type Entry, type TaskDetails } from '../shared/office';
import { fill, type Texts } from '../shared/texts';
import { actionWords, Avatar, BackLink, Heading, jobOf, ProblemLine, reasonWords, StateMark, taskLine, timeOf, whoAndWhere, type ScreenProps } from './parts';
import { ChangedFiles } from './ChangedFiles';
import { TaskMoney } from './Money';
import { QuestionCard } from './QuestionCard';
import { useAction, useDraft } from './useOffice';

export function TaskScreen({ office, texts, language, go, from, taskId }: ScreenProps & { taskId: string }) {
  const t = texts.task;
  const [entries, setEntries] = useState<Entry[]>([]);
  const [text, setText] = useDraft(`task ${taskId}`);
  const { busy, problem, run } = useAction();
  const task = office.tasks.find(({ id }) => id === taskId);
  const place = task && whoAndWhere(task, office);

  // The office is a new object after every change, so the conversation is asked for again.
  useEffect(() => {
    let current = true;
    window.office.getTask(taskId).then((details: TaskDetails | null) => { if (current && details) setEntries(details.entries); }, () => undefined);
    return () => { current = false; };
  }, [taskId, office]);

  if (!task || !place) return <><BackLink texts={texts} go={go} from={from} /><Heading title={t.unknown} /></>;
  const { worker, project } = place;
  const partOf = office.teams.find(({ id }) => id === task.teamId);
  const ended = isEnded(task);
  const line = task.reason ? '' : taskLine(task, office, texts);
  const reason = task.reason && reasonWords(task.reason, texts);
  const talk = entries.flatMap((entry) => (entry.kind === 'you' || entry.kind === 'worker' ? [entry] : []));
  const log = entries.filter((entry) => entry.kind === 'action' || entry.kind === 'answer' || entry.kind === 'undone');
  const goOn = (words: string): void => { run(() => window.office.continueTask({ id: taskId, text: words }), () => { setText(''); }); };

  return (
    <>
      <BackLink texts={texts} go={go} from={from} />
      <Heading title={task.title}>
        {!ended && <button type="button" className="button" aria-disabled={busy} onClick={() => { run(() => window.office.stopTask(taskId)); }}>{t.stop}</button>}
      </Heading>
      <div className="facts">
        <StateMark state={task.state} texts={texts} />
        <span className="who"><Avatar worker={worker} workers={office.workers} />{worker.name}, {jobOf(worker, texts)}</span>
        <span>{project.name}</span>
        {task.startedAt && <span>{fill(t.started, { time: timeOf(task.startedAt, language) })}</span>}
        {task.endedAt && ended && <span>{fill(t.ended, { time: timeOf(task.endedAt, language) })}</span>}
      </div>
      {partOf && <p>{fill(texts.teamWork.partOf, { title: partOf.title })}. <button type="button" className="link" onClick={() => { go({ name: 'team', teamId: partOf.id }); }}>{texts.teamWork.openWork}</button></p>}
      {line && <p className="lead" role="status">{line}</p>}
      <ProblemLine problem={problem} texts={texts} />
      {reason && (
        <div className={task.state === 'error' ? 'error' : 'note'}>
          <b>{reason.title}</b>
          <p>{reason.text}</p>
          {task.detail && <p>{fill(t.said, { text: task.detail })}</p>}
        </div>
      )}
      {task.questions.map((question) => <QuestionCard key={question.id} {...{ task, question, office, texts }} />)}
      <div className="with-side">
        <div className="fields">
          <section className="card">
            <h2>{t.talk}</h2>
            {talk.map((entry) => (
              <div key={entry.key} className={`said said-${entry.kind}`}>
                <b>{entry.kind === 'you' ? t.you : worker.name}</b>
                {/* Only as plain text: a model must not be able to draw in our window. */}
                <p>{entry.text}</p>
              </div>
            ))}
          </section>
          <ChangedFiles key={`${task.state} ${task.endedAt ?? ''}`} task={task} office={office} texts={texts} />
          {ended && (worker.fired || project.removed ? <p className="note">{worker.fired ? t.fired : t.removed}</p> : (
            <section className="fields">
              {task.state !== 'done' && (
                <div className="actions">
                  <button type="button" className="main-button" aria-disabled={busy} onClick={() => { goOn(''); }}>{t.going}</button>
                  <p className="hint">{t.goingHint}</p>
                </div>
              )}
              <form className="field" onSubmit={(event) => { event.preventDefault(); goOn(text); }}>
                <label htmlFor="more">{t.more}</label>
                <p className="hint" id="more-hint">{t.moreHint}</p>
                <textarea id="more" rows={3} maxLength={20_000} value={text} aria-describedby="more-hint" onChange={(event) => { setText(event.target.value); }} />
                <div className="actions"><button type="submit" className="button" aria-disabled={busy}>{t.send}</button></div>
              </form>
            </section>
          ))}
        </div>
        <div className="fields">
          <TaskMoney {...{ task, office, texts, language }} />
          <section>
            <h2>{t.log}</h2>
            {log.length === 0 && <p className="hint">{t.noLog}</p>}
            <ol className="log">
              {log.map((entry) => <li key={entry.key}><time dateTime={entry.at}>{timeOf(entry.at, language)}</time><span>{logWords(entry, texts)}</span></li>)}
            </ol>
          </section>
        </div>
      </div>
    </>
  );
}

function logWords(entry: Extract<Entry, { kind: 'action' | 'answer' | 'undone' }>, texts: Texts): string {
  if (entry.kind === 'undone') return fill(texts.undo.done, { files: entry.files.join(', ') });
  if (entry.kind === 'answer') return `${texts.questions.answers[entry.answer]}: ${texts.questions.kinds[entry.question]}, ${entry.target}`;
  return actionWords(entry.tool, entry.target, texts) + (entry.status === 'error' ? ` (${texts.actions.failed})` : '');
}
