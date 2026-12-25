import { describe, expect, it } from 'vitest';
import { byDay, everything, findTasks, type HistoryFilter } from '../../src/shared/history';
import type { TaskState, TaskView } from '../../src/shared/office';

const now = new Date(2026, 11, 25, 0, 30);
const at = (day: number, hour: number, minute = 0): string => new Date(2026, 11, day, hour, minute).toISOString();
const task = (id: string, state: TaskState, startedAt: string | null, changes: Partial<TaskView> = {}): TaskView => ({
  id, workerId: 'w1', projectId: 'p1', title: id, state, reason: null, detail: '', createdAt: at(1, 1), startedAt, endedAt: null,
  wait: null, questions: [], action: null, retry: null, ...changes,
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
});
