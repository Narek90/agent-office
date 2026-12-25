import { describe, expect, it } from 'vitest';
import { inside, overlap } from '../../src/core/folders';
import { titleOf } from '../../src/core/office';
import { planQueue } from '../../src/core/tasks/queue';
import { canMove } from '../../src/core/tasks/states';
import type { TaskState } from '../../src/shared/office';

const states: TaskState[] = ['queued', 'starting', 'working', 'waiting', 'done', 'stopped', 'error'];

describe('states of a task', () => {
  it('allows only these moves', () => {
    expect(Object.fromEntries(states.map((from) => [from, states.filter((to) => canMove(from, to))]))).toEqual({
      queued: ['starting', 'stopped'],
      starting: ['working', 'waiting', 'done', 'stopped', 'error'],
      working: ['waiting', 'done', 'stopped', 'error'],
      waiting: ['working', 'done', 'stopped', 'error'],
      done: ['queued'], stopped: ['queued'], error: ['queued'],
    });
  });
});

describe('the plan of the queue', () => {
  const place = (id: string, path: string, writes = true) => ({ id, path, writes });

  it('lets other folders overtake, but keeps the order in one folder', () => {
    expect([...planQueue([place('run', 'C:\\a')], [place('1', 'C:\\A'), place('2', 'C:\\a'), place('3', 'C:\\b')], 2)]).toEqual([
      ['1', { kind: 'folder', taskId: 'run' }], ['2', { kind: 'folder', taskId: 'run' }], ['3', null],
    ]);
  });

  it('a waiting task for the outer folder is not overtaken from inside', () => {
    const plan = planQueue([place('run', 'C:\\a\\one')], [place('outer', 'C:\\a'), place('inner', 'C:\\a\\two')], 5);
    expect(plan.get('outer')).toEqual({ kind: 'folder', taskId: 'run' });
    expect(plan.get('inner')).toEqual({ kind: 'folder', taskId: 'outer' });
  });

  it('readers share the folder but count towards the limit', () => {
    expect([...planQueue([place('run', 'C:\\a')], [place('r1', 'C:\\a', false), place('r2', 'C:\\a', false)], 2).values()]).toEqual([null, { kind: 'limit' }]);
  });

  it('starts nothing when the limit was lowered below what runs', () => {
    expect([...planQueue([place('1', 'C:\\a'), place('2', 'C:\\b')], [place('3', 'C:\\c')], 1).values()]).toEqual([{ kind: 'limit' }]);
  });
});

it('compares folders as Windows does', () => {
  expect(inside('C:\\Работа\\Сайт', 'c:\\работа')).toBe(true);
  expect(inside('C:\\Работа 2', 'C:\\Работа')).toBe(false);
  expect(inside('C:\\x', 'C:\\')).toBe(true);
  expect(overlap('C:\\a', 'C:\\a\\b')).toBe(true);
  expect(overlap('C:\\a\\c', 'C:\\a\\b')).toBe(false);
});

it('makes a short title from the first line', () => {
  expect(titleOf('Коротко\nи дальше')).toBe('Коротко');
  const long = titleOf('Напиши короткое новогоднее поздравление для покупателей, тёплый тон, до 500 знаков');
  expect(long).toBe('Напиши короткое новогоднее поздравление для покупателей…');
  expect(titleOf('ы'.repeat(100))).toHaveLength(61);
});
