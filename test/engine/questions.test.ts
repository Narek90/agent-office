import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { TestOffice } from './office';

let office: TestOffice;
afterEach(async () => { await office.close(); });

describe('questions before actions', () => {
  it('refusing leaves the file alone and the worker goes on', async () => {
    office = await TestOffice.open();
    const { engine, model, project } = office;
    const file = join(project, 'важное.txt');
    writeFileSync(file, 'старое');
    model.play({ tool: 'write', input: { filePath: file, content: 'новое' } }, { text: 'Хорошо, не трогаю.' });
    await engine.start();
    await engine.send(await engine.createSession(project, 'Отказ'), office.message('Перепиши'));
    const question = await office.waitFor('permission');
    await engine.answerPermission(question.id, 'reject', 'Оставь файл как есть');
    await office.waitFor('text', (event) => event.text === 'Хорошо, не трогаю.');
    expect(readFileSync(file, 'utf8')).toBe('старое');
    expect(JSON.stringify(model.requests[1]?.body)).toContain('Оставь файл как есть');
    await expect(engine.answerPermission(question.id, 'once')).rejects.toThrow('no longer waiting');
  });

  it.each([
    ['a command', 'bash', () => ({ command: 'echo hi', description: 'test' }), 'bash'],
    ['a secret file', 'read', (project: string) => ({ filePath: join(project, '.env') }), 'read'],
    ['a website', 'webfetch', () => ({ url: 'http://127.0.0.1:9/', format: 'text' }), 'webfetch'],
    ['a file outside the project', 'read', (project: string) => ({ filePath: join(project, '..', 'чужой.txt') }), 'external_directory'],
    ['a search', 'grep', () => ({ pattern: 'SECRET' }), 'grep'],
  ])('asks before %s', async (_name, tool, input, action) => {
    office = await TestOffice.open();
    const { engine, model, project } = office;
    writeFileSync(join(project, '.env'), 'SECRET=в-файле');
    writeFileSync(join(project, '..', 'чужой.txt'), 'SECRET=чужой');
    model.play({ tool, input: input(project) }, { text: 'Понял.' });
    await engine.start();
    await engine.send(await engine.createSession(project, 'Вопрос'), office.message('Сделай'));
    const question = await office.waitFor('permission');
    expect(question.action).toBe(action);
    await engine.answerPermission(question.id, 'reject');
    await office.waitFor('status', (event) => event.status === 'idle');
    expect(JSON.stringify(model.requests)).not.toMatch(/SECRET=/);
  });
});
