import { describe, expect, it } from 'vitest';
import { byDay, everything, findSpending, findTasks, type HistoryFilter, type SpendingView } from '../../src/shared/history';
import { nothing, tokensOf } from '../../src/shared/spending';
import type { TaskState, TaskView } from '../../src/shared/office';

const now = new Date(2026, 11, 25, 0, 30);
const at = (day: number, hour: number, minute = 0): string => new Date(2026, 11, day, hour, minute).toISOString();
const task = (id: string, state: TaskState, startedAt: string | null, changes: Partial<TaskView> = {}): TaskView => ({
  id, workerId: 'w1', projectId: 'p1', title: id, state, reason: null, detail: '', createdAt: at(1, 1), startedAt, endedAt: null,
  wait: null, questions: [], action: null, retry: null, spent: [], portion: 0, ...changes,
});
const all = [
  task('сегодня', 'done', at(25, 0, 10)), task('Ёлка поздно вчера', 'error', at(24, 23, 59), { workerId: 'w2' }), task('позавчера', 'stopped', at(23, 12), { projectId: 'p2' }),
  task('идёт с позавчера', 'working', at(23, 13)), task('неделя', 'done', at(19, 0)), task('восемь дней', 'done', at(18, 23)), task('месяц', 'waiting', at(1, 9)),
  task('в очереди', 'queued', null), task('остановлена в очереди', 'stopped', null, { endedAt: at(24, 10) }), task('начинает', 'starting', at(25, 0, 20)),
];
const found = (filter: Partial<HistoryFilter>) => findTasks(all, { ...everything, ...filter }, now).map(({ id }) => id);

describe('history', () => {
  it('shows all started tasks, the newest first, without the queue', () => {
    expect(found({})).toEqual(['начинает', 'сегодня', 'Ёлка поздно вчера', 'остановлена в очереди', 'идёт с позавчера', 'позавчера', 'неделя', 'восемь дней', 'месяц']);
  });

  it.each<[string, Partial<HistoryFilter>, string[]]>([
    ['today, right after midnight, with everything that still runs', { period: 'today' }, ['начинает', 'сегодня', 'идёт с позавчера', 'месяц']],
    ['yesterday and today', { period: 'two-days', state: 'error' }, ['Ёлка поздно вчера']],
    ['a week begins at midnight', { period: 'week', state: 'done' }, ['сегодня', 'неделя']],
    ['words in any case, and ё as е', { text: ' елка ' }, ['Ёлка поздно вчера']],
    ['a worker', { workerId: 'w2' }, ['Ёлка поздно вчера']],
    ['a project', { projectId: 'p2' }, ['позавчера']],
    ['starting counts as working', { state: 'working' }, ['начинает', 'идёт с позавчера']],
    ['nothing', { text: 'нет такого' }, []],
  ])('%s', (_name, filter, expected) => { expect(found(filter)).toEqual(expected); });

  it('groups by the days of this computer', () => {
    expect(byDay(findTasks(all, everything, now)).map(({ tasks }) => tasks.length)).toEqual([2, 2, 2, 1, 1, 1]);
    expect(byDay([])).toEqual([]);
  });

  it('splits the money by days, workers and projects, also for a task that went on after midnight', () => {
    const spent = (day: string, cost: number, input = 10) => ({ ...nothing, day: `2026-12-${day}`, cost, input });
    const tasks = [
      task('два дня', 'done', at(25, 0, 10), { spent: [spent('24', 0.1), spent('25', 0.2)] }),
      task('вчера', 'done', at(24, 9), { workerId: 'w2', projectId: 'p2', spent: [spent('24', 0.2)] }),
      task('продолжение ждёт', 'queued', null, { spent: [spent('10', 1)] }),
    ];
    const rows = (by: SpendingView, filter: Partial<HistoryFilter> = {}) => findSpending(tasks, { ...everything, ...filter }, now, by).map(({ key, spent: { cost } }) => [key, cost]);
    expect(rows('day')).toEqual([['2026-12-25', 0.2], ['2026-12-24', 0.3], ['2026-12-10', 1]]);
    expect(rows('worker')).toEqual([['w1', 1.3], ['w2', 0.2]]);
    expect(rows('project', { period: 'two-days' })).toEqual([['p1', 0.3], ['p2', 0.2]]);
    expect(rows('day', { period: 'today' })).toEqual([['2026-12-25', 0.2]]);
    expect(rows('day', { workerId: 'w2' })).toEqual([['2026-12-24', 0.2]]);
    expect(rows('day', { state: 'error' })).toEqual([]);
    // The HR agent has no tasks: a filter by a worker or by words must not show its money.
    const hr = [spent('24', 0.5), spent('10', 0.1)];
    const withHr = (by: SpendingView, filter: Partial<HistoryFilter> = {}) => findSpending(tasks, { ...everything, ...filter }, now, by, [{ key: 'hiring', spent: hr }]).map(({ key, spent: { cost } }) => [key, cost]);
    expect(withHr('day', { period: 'two-days' })).toEqual([['2026-12-25', 0.2], ['2026-12-24', 0.8]]);
    expect(withHr('worker')).toEqual([['w1', 1.3], ['hiring', 0.6], ['w2', 0.2]]);
    expect(withHr('worker', { workerId: 'w2' })).toEqual([['w2', 0.2]]);
    expect(findSpending(tasks, everything, now, 'worker').map(({ spent: used }) => tokensOf(used))).toEqual([30, 10]);
  });
});
