import { useEffect, useRef, useState, type ReactNode } from 'react';
import { problems, type Problem } from '../shared/connections';
import type { OfficeProblem, OfficeView, Project, Reason, TaskState, TaskView, Worker } from '../shared/office';
import { fill, type Language, type Texts } from '../shared/texts';
import { Icon, type IconName } from './Icon';

export const sections = ['office', 'projects', 'history', 'settings'] as const;
export type Section = (typeof sections)[number];
export type Page =
  | { name: Section }
  | { name: 'hire'; workerId: string | null }
  | { name: 'give'; workerId: string | null; projectId: string | null }
  | { name: 'give-team' }
  | { name: 'team'; teamId: string }
  | { name: 'task'; taskId: string };

export interface ScreenProps {
  office: OfficeView;
  texts: Texts;
  language: Language;
  go: (page: Page) => void;
  /** The section from which this page was opened. */
  from: Section;
}

/** Every screen begins with its heading, and the reading place moves there. */
export function Heading({ title, lead, children }: { title: string; lead?: string; children?: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, []);
  return (
    <header className="heading">
      <div>
        <h1 ref={heading} tabIndex={-1}>{title}</h1>
        {lead && <p className="lead">{lead}</p>}
      </div>
      {children && <div className="actions">{children}</div>}
    </header>
  );
}

export function BackLink({ texts, go, from }: Pick<ScreenProps, 'texts' | 'go' | 'from'>) {
  return <button type="button" className="back" onClick={() => { go({ name: from }); }}><Icon name="back" />{texts.nav[from]}</button>;
}

export const jobOf = ({ role, position }: Pick<Worker, 'role' | 'position'>, texts: Texts): string => position || texts.roles[role].name;

/** The colour depends on the place in the team, so it stays the same everywhere. */
export function Avatar({ worker, workers, large = false }: { worker: Pick<Worker, 'id' | 'name'>; workers: readonly Worker[]; large?: boolean }) {
  const place = workers.findIndex(({ id }) => id === worker.id);
  const color = (place < 0 ? workers.length : place) % 6;
  return <span className={`avatar avatar-${String(color)}${large ? ' avatar-large' : ''}`} aria-hidden="true">{String.fromCodePoint(worker.name.trim().codePointAt(0) ?? 63).toUpperCase()}</span>;
}

const stateIcons: Record<TaskState, IconName> = {
  queued: 'queued', starting: 'working', working: 'working', waiting: 'waiting', done: 'done', stopped: 'stopped', error: 'error',
};
export function StateMark({ state, texts }: { state: TaskState; texts: Texts }) {
  return <span className={`state state-${state}`}><Icon name={stateIcons[state]} />{texts.task.states[state]}</span>;
}

export function ProblemLine({ problem, texts }: { problem: OfficeProblem | null; texts: Texts }) {
  return problem && <p className="error" role="alert">{texts.officeProblems[problem]}</p>;
}

/** Asks again before something that cannot be taken back at once. */
export function Sure({ label, question, yes, texts, onYes, asButton = false }: { label: string; question: string; yes: string; texts: Texts; onYes: () => void; asButton?: boolean }) {
  const [asking, setAsking] = useState(false);
  const [refused, setRefused] = useState(false);
  // After "no" the keyboard is back where it was.
  if (!asking) return <button type="button" autoFocus={refused} className={asButton ? 'button' : 'link'} onClick={() => { setAsking(true); }}>{label}</button>;
  return (
    <div className="sure" role="group" aria-label={question}>
      <b>{question}</b>
      <div className="actions">
        <button type="button" className="danger-button" onClick={() => { setRefused(false); setAsking(false); onYes(); }}>{yes}</button>
        <button type="button" className="button" autoFocus onClick={() => { setRefused(true); setAsking(false); }}>{texts.questions.no}</button>
      </div>
    </div>
  );
}

/** Only the mark is shown, so the name of the task goes into the words for a screen reader. */
export function StopButton({ task, texts, onStop }: { task: TaskView; texts: Texts; onStop: (id: string) => void }) {
  const queued = task.state === 'queued';
  const words = fill(queued ? texts.office.unqueue : texts.office.stop, { task: task.title });
  return <button type="button" className="icon-button" aria-label={words} title={words} onClick={() => { onStop(task.id); }}><Icon name={queued ? 'close' : 'stopped'} /></button>;
}

const isServiceProblem = (reason: Reason): reason is Problem => (problems as readonly string[]).includes(reason);
export function reasonWords(reason: Reason, texts: Texts): { title: string; text: string } {
  return isServiceProblem(reason) ? texts.problems[reason] : texts.reasons[reason];
}

export function actionWords(tool: string, target: string, texts: Texts): string {
  const known = Object.hasOwn(texts.actions, tool) && tool !== 'failed' && tool !== 'other';
  const words = known ? texts.actions[tool as keyof Texts['actions']] : `${texts.actions.other} «${tool}»`;
  return target ? `${words}: ${target}` : words;
}

/** What is going on with the task, in one line. */
export function taskLine(task: TaskView, office: OfficeView, texts: Texts): string {
  const t = texts.task;
  if (task.reason) return reasonWords(task.reason, texts).title;
  if (task.state === 'queued') {
    if (task.wait?.kind !== 'folder') return task.wait ? t.wait[task.wait.kind] : t.wait.soon;
    const { taskId } = task.wait;
    const other = office.tasks.find(({ id }) => id === taskId);
    return fill(t.wait.folder, { task: other?.title ?? '', name: office.workers.find(({ id }) => id === other?.workerId)?.name ?? '' });
  }
  if (task.state === 'working') {
    if (task.retry !== null) return fill(t.retry, { count: String(task.retry) });
    return task.action ? actionWords(task.action.tool, task.action.target, texts) : t.thinking;
  }
  return '';
}

export function whoAndWhere(task: TaskView, office: OfficeView): { worker: Worker; project: Project } | null {
  const worker = office.workers.find(({ id }) => id === task.workerId);
  const project = office.projects.find(({ id }) => id === task.projectId);
  return worker && project ? { worker, project } : null;
}

export function timeOf(value: string, language: Language): string {
  const date = new Date(value);
  const today = date.toDateString() === new Date().toDateString();
  return new Intl.DateTimeFormat(language, today ? { timeStyle: 'short' } : { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}
