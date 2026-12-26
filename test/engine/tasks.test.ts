import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { filesContaining, realKey, TestOffice } from './office';

let office: TestOffice;
afterEach(async () => { await office.close(); });

describe.each(['anthropic', 'openai'] as const)('a task through the real engine, %s format', (format) => {
  it('creates a file after permission, counts the usage and never sees the key', async () => {
    office = await TestOffice.open(format);
    const { engine, model, project } = office;
    const file = join(project, 'привет.txt');
    model.play({ tool: 'write', input: { filePath: file, content: 'Привет из движка' } }, { text: 'Файл готов, посмотрите.' });
    model.usage = { input: 120, output: 30, cacheRead: 40, cacheWrite: format === 'anthropic' ? 50 : 0 };

    await engine.start();
    const session = await engine.createSession(project, 'Проверка');
    await engine.send(session, office.message('Создай файл'));

    const question = await office.waitFor('permission');
    expect(question).toMatchObject({ sessionId: session, action: 'edit' });
    expect(existsSync(file)).toBe(false);
    await engine.answerPermission(question.id, 'once');

    await office.waitFor('status', (event) => event.status === 'idle');
    expect(readFileSync(file, 'utf8')).toBe('Привет из движка');
    expect(office.events.findLast((event) => event.type === 'text')).toMatchObject({ text: 'Файл готов, посмотрите.' });
    expect(office.events).toContainEqual(expect.objectContaining({ type: 'tool', tool: 'write', status: 'completed' }));
    expect(office.events.some((event) => event.type === 'text' && event.text.includes('Создай файл'))).toBe(false);

    const usage = office.events.filter((event) => event.type === 'usage');
    expect(usage.map((event) => event.tokens)).toEqual(Array(2).fill({
      input: 120, output: 30, reasoning: 0, cacheRead: 40, cacheWrite: format === 'anthropic' ? 50 : 0,
    }));

    // The proxy counts the same without the engine, and knows whose request it was.
    expect(office.usage).toEqual(Array(2).fill({
      tokens: { input: 120, output: 30, cacheRead: 40, cacheWrite: format === 'anthropic' ? 50 : 0 }, charged: null, estimated: false,
    }));
    expect(office.sessions).toEqual([session, session]);

    // Only the two steps of the task were paid for: no hidden requests.
    expect(model.requests).toHaveLength(2);
    for (const { headers } of model.requests) {
      expect(format === 'anthropic' ? headers['x-api-key'] : headers.authorization).toBe(format === 'anthropic' ? realKey : `Bearer ${realKey}`);
    }
    expect(JSON.stringify(model.requests.map(({ body }) => body))).toContain('Ты работник для проверки.');

    await engine.stop();
    expect(filesContaining(office.root, 'Мой проект').length).toBeGreaterThan(0);
    expect(filesContaining(office.root, realKey)).toEqual([]);
    expect(filesContaining(office.root, office.proxy.password)).toEqual([]);
    expect(JSON.stringify(office.events)).not.toContain(realKey);
  });
});
