import { isEnded, type TaskState, type TaskView } from './office';

export const periods = ['all', 'today', 'two-days', 'week', 'month'] as const;
export type Period = (typeof periods)[number];
export const historyStates = ['all', 'waiting', 'working', 'done', 'stopped', 'error'] as const;
export type HistoryState = (typeof historyStates)[number];

export interface HistoryFilter {
  text: string;
  workerId: string | null;
  projectId: string | null;
  period: Period;
  state: HistoryState;
}
export const everything: HistoryFilter = { text: '', workerId: null, projectId: null, period: 'all', state: 'all' };

const days: Record<Exclude<Period, 'all'>, number> = { today: 1, 'two-days': 2, week: 7, month: 30 };
const groupOf = (state: TaskState): TaskState => (state === 'starting' ? 'working' : state);
// Russian writers often put "\u0435" in place of "\u0451".
const plain = (text: string): string => text.toLocaleLowerCase().replaceAll('\u0451', '\u0435').trim();

/** A task can be stopped in the queue, before it has begun. */
export const begunAt = (task: TaskView): string => task.startedAt ?? task.endedAt ?? task.createdAt;

/** Tasks that wait in the queue are not history yet. The newest one is first. */
export function findTasks(tasks: readonly TaskView[], { text, workerId, projectId, period, state }: HistoryFilter, now: Date): TaskView[] {
  const since = period === 'all' ? null : new Date(now.getFullYear(), now.getMonth(), now.getDate() - days[period] + 1);
  const words = plain(text);
  return tasks
    .filter((task) => task.state !== 'queued'
      && (workerId === null || task.workerId === workerId)
      && (projectId === null || task.projectId === projectId)
      && (state === 'all' || groupOf(task.state) === state)
      // A task that still runs belongs to today, whenever it began.
      && (since === null || !isEnded(task) || new Date(begunAt(task)) >= since)
      && plain(task.title).includes(words))
    .sort((a, b) => begunAt(b).localeCompare(begunAt(a)));
}

/** Expects the order of findTasks. */
export function byDay(tasks: readonly TaskView[]): { day: string; tasks: TaskView[] }[] {
  const found: { day: string; tasks: TaskView[] }[] = [];
  for (const task of tasks) {
    const day = new Date(begunAt(task)).toDateString();
    const last = found.at(-1);
    if (last?.day === day) last.tasks.push(task);
    else found.push({ day, tasks: [task] });
  }
  return found;
}
