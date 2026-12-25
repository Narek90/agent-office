import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { texts } from '../../src/shared/texts';
import type { FakeStep } from '../fake-models/fake-model';
import { allow, hire, id, model, most, office, project, reach, root, said, store, view } from './workers';

describe('workers with the real engine', () => {
  it('one worker does a task in three projects at once', async () => {
    model.choose = (request): FakeStep => {
      const place = /Проект (\d)/.exec(JSON.stringify(request.body))?.[0] ?? '';
      return request.body['messages'] && said(request).includes('"role":"tool"') ? { text: `Готово: ${place}` }
        : { tool: 'write', input: { filePath: join(root, place, 'итог.txt'), content: place } };
    };
    const names = ['Проект 1', 'Проект 2', 'Проект 3'];
    const projectIds = names.map(project);
    id(office.giveTask({ workerId: hire('Вера'), projectIds, text: 'Напиши итог' }));
    const tasks = projectIds.map((projectId) => office.view().tasks.find((task) => task.projectId === projectId)?.id ?? '');
    // All three wait for the person at the same moment, so they really go in parallel.
    for (const task of tasks) await reach(task, 'waiting');
    expect(most).toBe(3);
    for (const name of names) expect(existsSync(join(root, name, 'итог.txt'))).toBe(false);
    for (const task of tasks) await allow(task);
    for (const [index, task] of tasks.entries()) {
      await reach(task, 'done');
      const name = names[index] ?? '';
      expect(readFileSync(join(root, name, 'итог.txt'), 'utf8')).toBe(name);
      expect(office.details(task)?.entries.at(-1)).toMatchObject({ kind: 'worker', text: `Готово: ${name}` });
      expect(store.copies(task)).toMatchObject([{ path: join(root, name, 'итог.txt'), copy: null }]);
    }
  });

  it('two workers queue for one folder, and a reader does not wait', async () => {
    const folder = project('Общая');
    const file = join(root, 'Общая', 'x.txt');
    model.choose = (request): FakeStep => {
      const talk = said(request);
      if (talk.includes('Просто посмотри')) return { text: 'Посмотрел' };
      const who = talk.includes('первая') ? 'первая' : 'вторая';
      return talk.includes('"role":"tool"') ? { text: who } : { tool: 'write', input: { filePath: file, content: who } };
    };
    const give = (workerId: string, text: string): string => id(office.giveTask({ workerId, projectIds: [folder], text }));
    const first = give(hire('Вера'), 'первая');
    const second = give(hire('Глеб'), 'вторая');
    const reader = give(hire('Тимур', 'look'), 'Просто посмотри');
    await reach(first, 'waiting');
    await reach(reader, 'done');
    expect(view(second)).toMatchObject({ state: 'queued', wait: { kind: 'folder', taskId: first } });
    await allow(first);
    await reach(first, 'done');
    expect(readFileSync(file, 'utf8')).toBe('первая');
    // A new file is only overwritten after the person agrees, and the old content is kept.
    await allow(second);
    await reach(second, 'done');
    expect(readFileSync(file, 'utf8')).toBe('вторая');
    expect(readFileSync(store.copies(second)[0]?.copy ?? '', 'utf8')).toBe('первая');
  });

  it('a reader cannot change anything', async () => {
    const folder = project('Чтение');
    model.play({ tool: 'write', input: { filePath: join(root, 'Чтение', 'x.txt'), content: 'x' } }, { tool: 'bash', input: { command: 'echo 1 > y.txt', description: 'y' } }, { text: 'Описал в отчёте' });
    const task = id(office.giveTask({ workerId: hire('Тимур', 'look'), projectIds: [folder], text: 'Посмотри' }));
    await reach(task, 'done');
    expect(['x.txt', 'y.txt'].some((name) => existsSync(join(root, 'Чтение', name)))).toBe(false);
    expect(said(model.requests[1] ?? { path: '', headers: {}, body: {} })).toContain(texts.ru.worker.refusedLook);
    expect(office.details(task)?.entries.filter(({ kind }) => kind === 'answer')).toMatchObject([{ answer: 'not-allowed' }, { answer: 'not-allowed' }]);
  });
});
