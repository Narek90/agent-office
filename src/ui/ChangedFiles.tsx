import { useEffect, useState } from 'react';
import { isEnded, type FileChange, type OfficeProblem, type OfficeView, type TaskView } from '../shared/office';
import { fill, type Texts } from '../shared/texts';
import { ProblemLine, Sure } from './parts';

/** Files that the task has edited, and the way back. */
export function ChangedFiles({ task, office, texts }: { task: TaskView; office: OfficeView; texts: Texts }) {
  const t = texts.undo;
  const [changes, setChanges] = useState<FileChange[]>([]);
  const [problem, setProblem] = useState<OfficeProblem | null>(null);
  const [left, setLeft] = useState(0);
  const [busy, setBusy] = useState(false);
  const ended = isEnded(task);

  useEffect(() => {
    if (!ended) return;
    let current = true;
    const refresh = (): void => {
      window.office.getChanges(task.id).then((next) => { if (current) setChanges(next); }, () => undefined);
    };
    refresh();
    // The person may have changed a file in another program and come back.
    window.addEventListener('focus', refresh);
    return () => {
      current = false;
      window.removeEventListener('focus', refresh);
    };
  }, [task.id, ended, office]);

  const undo = (path: string | null): void => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    setLeft(0);
    window.office.undoEdits({ taskId: task.id, path }).then((result) => {
      if (result.ok) setLeft(result.left);
      else setProblem(result.problem);
      return window.office.getChanges(task.id).then(setChanges);
    }).catch(() => { setProblem('undo-failed'); }).finally(() => { setBusy(false); });
  };

  if (!ended || (changes.length === 0 && !problem)) return null;
  return (
    <section className="card" aria-busy={busy}>
      <h2>{t.title}</h2>
      <ul className="rows files">
        {changes.map((change) => (
          <li key={change.path}>
            <span>
              <b>{change.name}</b>
              <small>{t.kinds[change.kind]}</small>
              {change.state !== 'ready' && <small className={change.state === 'same' ? undefined : 'warning'}>{t.states[change.state]}</small>}
              {change.state === 'conflict' && (
                <Sure label={t.force} question={fill(t.forceSure, { name: change.name })} yes={t.forceYes} texts={texts} onYes={() => { undo(change.path); }} />
              )}
            </span>
          </li>
        ))}
      </ul>
      <ProblemLine problem={problem} texts={texts} />
      {left > 0 && <p className="error" role="alert">{fill(t.left, { count: String(left) })}</p>}
      {changes.some(({ state }) => state === 'ready') && <Sure label={t.button} question={t.sure} yes={t.yes} texts={texts} asButton onYes={() => { undo(null); }} />}
      <p className="hint">{t.note} <b>{t.commands}</b></p>
    </section>
  );
}
