import { dayOf, sum, tokensOf, type DaySpent, type Spent } from './spending';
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

const beginOf = (period: Period, now: Date): Date | null =>
  (period === 'all' ? null : new Date(now.getFullYear(), now.getMonth(), now.getDate() - days[period] + 1));

/** Tasks that wait in the queue are not history yet. The newest one is first. */
export function findTasks(tasks: readonly TaskView[], { text, workerId, projectId, period, state }: HistoryFilter, now: Date): TaskView[] {
  const since = beginOf(period, now);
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

export const spendingViews = ['day', 'worker', 'project'] as const;
export type SpendingView = (typeof spendingViews)[number];

/**
 * What the found tasks have used in this period. A task that went on for two days belongs to both of them,
 * so tasks that began earlier count too. The HR agent and the plans of teams have no tasks, so they are seen only without filters. Days go from the newest one, others from the most expensive.
 */
export function findSpending(tasks: readonly TaskView[], filter: HistoryFilter, now: Date, by: SpendingView, others: readonly { key: string; spent: readonly DaySpent[] }[] = []): { key: string; spent: Spent }[] {
  const since = beginOf(filter.period, now);
  const first = since && dayOf(since);
  const groups = new Map<string, Spent[]>();
  // Without the state "queued": a continued task may wait there, but its money is spent already.
  const queued = filter.state === 'all' ? tasks.filter((task) => task.state === 'queued').map((task) => ({ ...task, state: 'stopped' as const })) : [];
  const add = (parts: readonly DaySpent[], owner: string): void => {
    for (const part of parts) {
      if (first !== null && part.day < first) continue;
      const key = by === 'day' ? part.day : owner;
      groups.set(key, [...groups.get(key) ?? [], part]);
    }
  };
  for (const task of findTasks([...tasks, ...queued], { ...filter, period: 'all' }, now)) add(task.spent, by === 'worker' ? task.workerId : task.projectId);
  if (JSON.stringify({ ...filter, period: 'all' }) === JSON.stringify(everything)) for (const { key, spent } of others) add(spent, key);
  return [...groups].map(([key, parts]) => ({ key, spent: sum(parts) }))
    .sort((a, b) => (by === 'day' ? b.key.localeCompare(a.key) : b.spent.cost - a.spent.cost || tokensOf(b.spent) - tokensOf(a.spent)));
}
