import { useId, useState } from 'react';
import type { Question, TaskView } from '../shared/office';
import { Avatar, whoAndWhere, type Page, type ScreenProps } from './parts';

interface QuestionCardProps extends Pick<ScreenProps, 'office' | 'texts'> {
  task: TaskView;
  question: Question;
  /** Shown in the office, where it is not clear which task asks. */
  go?: (page: Page) => void;
}

export function QuestionCard({ task, question, office, texts, go }: QuestionCardProps) {
  const t = texts.questions;
  const [instead, setInstead] = useState('');
  const [busy, setBusy] = useState(false);
  const [late, setLate] = useState(false);
  const id = useId();
  const place = whoAndWhere(task, office);
  const { kind, target, diff, diffCut } = question;

  const answer = (yes: boolean): void => {
    if (busy) return;
    setBusy(true);
    // After an accepted answer the card disappears together with the question.
    window.office.answerQuestion({ taskId: task.id, questionId: question.id, yes, text: instead }).then(
      (accepted) => { if (!accepted) { setBusy(false); setLate(true); } },
      () => { setBusy(false); setLate(true); },
    );
  };

  return (
    <article className="question" aria-labelledby={`${id}-title`} aria-busy={busy}>
      {place && go && (
        <p className="question-who">
          <Avatar worker={place.worker} workers={office.workers} />
          <span><b>{place.worker.name}</b><br />
            <button type="button" className="link" onClick={() => { go({ name: 'task', taskId: task.id }); }}>{task.title}</button><br />{place.project.name}</span>
        </p>
      )}
      <h3 id={`${id}-title`}>{t.titles[kind]}</h3>
      <pre tabIndex={0} aria-labelledby={`${id}-title`}>{target}</pre>
      <p>{t.texts[kind]}</p>
      {diff !== '' && (
        <details>
          <summary>{t.changes}</summary>
          <pre className="diff" tabIndex={0} aria-label={t.changes}>
            {diff.split('\n').filter((line) => !/^(Index: |={10}|--- |\+\+\+ )/.test(line)).map((line, index) => (
              <span key={index} className={line.startsWith('+') ? 'added' : line.startsWith('-') ? 'removed' : undefined}>{`${line}\n`}</span>
            ))}
          </pre>
          {diffCut && <p>{t.cut}</p>}
        </details>
      )}
      <div className="field">
        <label htmlFor={`${id}-instead`}>{t.instead}</label>
        <input id={`${id}-instead`} type="text" autoComplete="off" maxLength={2_000} value={instead} onChange={(event) => { setInstead(event.target.value); }} />
      </div>
      <div className="answers">
        <button type="button" aria-disabled={busy} onClick={() => { answer(true); }}>{t.yes}</button>
        <button type="button" aria-disabled={busy} onClick={() => { answer(false); }}>{t.no}</button>
      </div>
      {late && <p role="alert">{t.late}</p>}
    </article>
  );
}
