import { expect, it } from 'vitest';
import { sum } from '../../src/shared/spending';
import { hire, id, model, office, open, project, reach, view } from './workers';

// The price in these tests: 2 $ for reading, 10 $ for writing and 0.10 $ for the cache, for a million tokens.
const look = { tool: 'glob', input: { pattern: '*.txt' } };
const give = (folder: string, text = 'Посмотри'): string => id(office.giveTask({ workerId: hire('Тимур', 'look'), projectIds: [folder], text }));

it('the cost of a task is right to the cent, and asks the service to count', async () => {
  model.usage = { input: 12_345, output: 789, cacheRead: 50_000, cacheWrite: 0 };
  model.play(look, { text: 'Готово' });
  const task = give(project('А'));
  await reach(task, 'done');
  // Two requests, each 0.02469 + 0.00789 + 0.005.
  expect(sum(view(task).spent)).toEqual({ input: 24_690, output: 1_578, cacheRead: 100_000, cacheWrite: 0, cost: 0.07516, unpriced: false, estimated: false });
  for (const { body } of model.requests) expect(body['stream_options']).toEqual({ include_usage: true });
});

it.each([
  ['day-limit', { dayMoney: 0.01, taskTokens: null }],
  ['task-limit', { dayMoney: null, taskTokens: 5_000 }],
] as const)('%s: the worker gets no third answer, and goes on when the person agrees', async (reason, limits) => {
  await office.close();
  open(limits);
  // Each answer costs 0.0052 $ and 2 520 tokens.
  model.usage = { input: 2_500, output: 20, cacheRead: 0, cacheWrite: 0 };
  model.play(look, look, look, look, { text: 'Не дошёл' });
  const task = give(project('А'));
  await reach(task, `stopped ${reason}`);
  expect(model.requests).toHaveLength(2);
  office.setSpendingLimits({ dayMoney: null, taskTokens: null });
  model.play({ text: 'Закончил' });
  id(office.continueTask(task, ''));
  await reach(task, 'done');
  expect(sum(view(task).spent).input).toBe(7_500);
});

it('a stopped answer is counted too', async () => {
  model.play({ text: 'Длинный ответ. '.repeat(200), delay: 50 });
  const task = give(project('А'));
  await expect.poll(() => office.details(task)?.entries.some(({ kind }) => kind === 'worker'), { timeout: 30_000 }).toBe(true);
  id(office.stopTask(task));
  await expect.poll(() => sum(view(task).spent).estimated, { timeout: 10_000 }).toBe(true);
  expect(sum(view(task).spent).output).toBeGreaterThan(0);
  expect(sum(view(task).spent).input).toBeGreaterThan(100);
});
