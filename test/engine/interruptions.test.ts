import { existsSync, readFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { killTree } from '../../src/engines/engine-process';
import { texts } from '../../src/shared/texts';
import { allow, engine, hire, id, model, office, open, project, reach, root, said, timeout, view } from './workers';

describe('interrupted work with the real engine', () => {
  it('stopping ends the command at once, frees the folder, and the task can go on', async () => {
    const folder = project('Стоп');
    const node = process.execPath.replaceAll('\\', '/');
    model.play({ tool: 'bash', input: { command: `& '${node}' -e "require('fs').writeFileSync('pid.txt', String(process.pid)); setTimeout(() => {}, 60000)"`, description: 'long' } }, { text: 'Продолжил' });
    const worker = hire('Вера');
    const task = id(office.giveTask({ workerId: worker, projectIds: [folder], text: 'Долго' }));
    await allow(task);
    const pidFile = join(root, 'Стоп', 'pid.txt');
    await expect.poll(() => existsSync(pidFile) && readFileSync(pidFile, 'utf8') !== '', { timeout }).toBe(true);
    const pid = Number(readFileSync(pidFile, 'utf8'));
    id(office.stopTask(task));
    expect(view(task)).toMatchObject({ state: 'stopped', reason: 'by-you' });
    const since = Date.now();
    id(office.continueTask(task, ''));
    await reach(task, 'done');
    expect(Date.now() - since).toBeLessThan(8_000);
    expect(() => process.kill(pid, 0)).toThrow();
    expect(said(model.requests.at(-1) ?? { path: '', headers: {}, body: {} })).toContain('Долго');
  });

  it('after a crash of the engine and after a restart of the program the conversation goes on', async () => {
    const folder = project('Сбой');
    model.play({ text: 'Первый ответ' }, { hang: true }, { hang: true }, { text: 'Последний ответ' });
    const task = id(office.giveTask({ workerId: hire('Вера'), projectIds: [folder], text: 'Первый вопрос' }));
    await reach(task, 'done');
    id(office.continueTask(task, 'Второй вопрос'));
    await expect.poll(() => model.requests.length, { timeout }).toBe(2);
    await killTree(engine.processId ?? 0);
    await reach(task, 'stopped engine-crashed');
    id(office.continueInterrupted());
    await expect.poll(() => model.requests.length, { timeout }).toBe(3);

    await office.close();
    open();
    await reach(task, 'stopped app-closed');
    id(office.continueInterrupted());
    await reach(task, 'done');
    const last = said(model.requests.at(-1) ?? { path: '', headers: {}, body: {} });
    for (const part of ['Первый вопрос', 'Первый ответ', 'Второй вопрос', texts.ru.worker.goOn]) expect(last).toContain(part);
  });

  it('tells the conversation again when the data of the engine is gone', async () => {
    const folder = project('Память');
    model.play({ text: 'Вышло 7' }, { text: 'Вышло 14' });
    const task = id(office.giveTask({ workerId: hire('Вера'), projectIds: [folder], text: 'Посчитай' }));
    await reach(task, 'done');
    await office.close();
    await rm(join(root, 'данные', 'engine'), { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
    open();
    id(office.continueTask(task, 'Дважды'));
    await reach(task, 'done');
    expect(said(model.requests.at(-1) ?? { path: '', headers: {}, body: {} })).toContain('Вышло 7');
    expect(office.details(task)?.entries.at(-1)).toMatchObject({ text: 'Вышло 14' });
  });
});
