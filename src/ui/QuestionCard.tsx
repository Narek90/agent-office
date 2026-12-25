import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { Decision, Question, TaskView } from '../shared/office';
import { fill, type Texts } from '../shared/texts';
import { Icon } from './Icon';
import { Avatar, whoAndWhere, type Page, type ScreenProps } from './parts';
import { useDraft } from './useOffice';

interface QuestionCardProps extends Pick<ScreenProps, 'office' | 'texts'> {
  task: TaskView;
  question: Question;
  /** Shown in the office, where it is not clear which task asks. */
  go?: (page: Page) => void;
}

export function QuestionCard({ task, question, office, texts, go }: QuestionCardProps) {
  const t = texts.questions;
  const [instead, setInstead] = useDraft(`question ${question.id}`);
  const [busy, setBusy] = useState(false);
  const [late, setLate] = useState(false);
  const [open, setOpen] = useState(false);
  const id = useId();
  const place = whoAndWhere(task, office);
  const { kind, target, diff, diffCut, dangers, similar, why } = question;
  const dangerous = dangers.length > 0;

  const answer = (decision: Decision): void => {
    if (busy) return;
    setBusy(true);
    // After an accepted answer the card disappears together with the question.
    window.office.answerQuestion({ taskId: task.id, questionId: question.id, decision, text: instead }).then(
      (accepted) => {
        if (accepted) setInstead('');
        else { setBusy(false); setLate(true); }
      },
      () => { setBusy(false); setLate(true); },
    );
  };

  const reasons = <ul className="dangers">{dangers.map((danger) => <li key={danger}>{t.dangers[danger]}</li>)}</ul>;
  const insteadField = (
    <div className="field">
      <label htmlFor={`${id}-instead`}>{t.instead}</label>
      <input id={`${id}-instead`} type="text" autoComplete="off" maxLength={2_000} value={instead} onChange={(event) => { setInstead(event.target.value); }} />
    </div>
  );
  const lateNote = late && <p role="alert">{t.late}</p>;

  return (
    <article className="question" aria-labelledby={`${id}-title`} aria-busy={busy}>
      {place && go && (
        <p className="question-who">
          <Avatar worker={place.worker} workers={office.workers} />
          <span><b>{place.worker.name}</b><br />
            <button type="button" className="link" onClick={() => { go({ name: 'task', taskId: task.id }); }}>{task.title}</button><br />{place.project.name}</span>
        </p>
      )}
      {dangerous && <p className="danger-mark"><Icon name="error" />{t.danger}</p>}
      <h3 id={`${id}-title`}>{t.titles[kind]}</h3>
      <pre tabIndex={0} aria-labelledby={`${id}-title`}>{target}</pre>
      {dangerous ? (
        <>
          {reasons}
          <button type="button" className="look" onClick={() => { setOpen(true); }}>{t.dangerLook}</button>
          {open && (
            <DangerDialog texts={texts} onClose={() => { setOpen(false); }}>
              <h2>{t.titles[kind]}</h2>
              <div className="error">{reasons}<p>{t.dangerNote}</p></div>
              <dl>
                {place && <><dt>{t.who}</dt><dd>{place.worker.name}, {texts.roles[place.worker.role].name}</dd><dt>{t.task}</dt><dd>{task.title}</dd><dt>{t.where}</dt><dd>{place.project.name}<br /><small>{place.project.path}</small></dd></>}
                {why && <><dt>{t.why}</dt><dd>«{why}»</dd></>}
              </dl>
              <p className="hint">{t.whole}</p>
              <pre tabIndex={0} aria-label={t.whole}>{target}</pre>
              {insteadField}
              <div className="danger-answers">
                <button type="button" className="danger-line" aria-disabled={busy} onClick={() => { answer('once'); }}>{t.yes}</button>
                <button type="button" className="main-button" aria-disabled={busy} onClick={() => { answer('no'); }}>{t.no}</button>
              </div>
              {lateNote}
              <p className="hint">{t.waits}</p>
            </DangerDialog>
          )}
        </>
      ) : (
        <>
          {why && <p>{t.why}: «{why}»</p>}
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
          {insteadField}
          <div className="answers">
            <button type="button" aria-disabled={busy} onClick={() => { answer('once'); }}>{t.yes}</button>
            <button type="button" aria-disabled={busy} onClick={() => { answer('no'); }}>{t.no}</button>
            {similar !== null && <button type="button" className="whole" aria-disabled={busy} aria-describedby={`${id}-similar`} onClick={() => { answer('similar'); }}>{t.similar}</button>}
          </div>
          {similar !== null && <p className="similar" id={`${id}-similar`}>{similarWords(question, similar, texts)}</p>}
          {lateNote}
        </>
      )}
    </article>
  );
}

function similarWords({ kind }: Question, value: string, texts: Texts): string {
  const words = texts.questions.similarMeans;
  return kind in words ? fill(words[kind as keyof typeof words], { value }) : '';
}

/** A separate window over everything, so that nobody says "yes" in passing. */
function DangerDialog({ texts, onClose, children }: { texts: Texts; onClose: () => void; children: ReactNode }) {
  const t = texts.questions;
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    // Enter pressed in passing means "no". The beginning of the text stays in view.
    dialog.current?.querySelector<HTMLElement>('.main-button')?.focus({ preventScroll: true });
  }, []);
  return (
    <dialog ref={dialog} className="danger-dialog" aria-label={t.danger} onClose={onClose}>
      <header>
        <Icon name="error" /><b>{t.danger}</b>
        <button type="button" aria-label={t.close} title={t.close} onClick={() => { dialog.current?.close(); }}><Icon name="close" /></button>
      </header>
      <div className="danger-body">{children}</div>
    </dialog>
  );
}
