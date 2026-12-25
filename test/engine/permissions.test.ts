import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Mode } from '../../src/shared/office';
import { hire, id, model, office, project, reach, root, said, view } from './workers';

const at = (name: string): string => join(root, 'Проект', name);
const put = (name: string, text: string): void => { writeFileSync(at(name), text); };
const read = (name: string): string | null => (existsSync(at(name)) ? readFileSync(at(name), 'utf8') : null);
const write = (name: string, content: string) => ({ tool: 'write', input: { filePath: at(name), content } });
const command = (text: string) => ({ tool: 'bash', input: { command: text, description: 'Проверка' } });
const give = (mode: Mode, modelId?: string): string => {
  const projectId = project('Проект');
  return id(office.giveTask({ workerId: hire('Вера', mode, modelId), projectIds: [projectId], text: 'Сделай' }));
};
const answers = (task: string) => office.details(task)?.entries.flatMap((entry) => (entry.kind === 'answer' ? [entry.answer] : []));

describe('permissions and undo with the real engine', () => {
  it('"edit files alone": edits go without questions and are undone, except a file that a person changed later', async () => {
    model.play({ tool: 'read', input: { filePath: at('старый.txt') } }, { tool: 'edit', input: { filePath: at('старый.txt'), oldString: 'было', newString: 'стало' } },
      write('старый.txt', 'совсем другое'), write('новый.txt', 'x'), write('общий.txt', 'работник'), command('echo 1 > команда.txt'), { text: 'Готово' });
    const task = give('edit');
    put('старый.txt', 'было\r\nпривет');
    put('общий.txt', 'раньше');
    await reach(task, 'waiting');
    expect(view(task).questions).toMatchObject([{ kind: 'command', dangers: [], why: 'Проверка' }]);
    expect([read('старый.txt'), read('новый.txt'), read('общий.txt'), read('команда.txt')]).toEqual(['совсем другое', 'x', 'работник', null]);
    await office.answer(task, view(task).questions[0]?.id ?? '', 'once', '');
    await reach(task, 'done');
    put('общий.txt', 'человек');
    expect(office.changes(task).map(({ name, kind, state }) => [name, kind, state])).toEqual([
      ['старый.txt', 'changed', 'ready'], ['новый.txt', 'new', 'ready'], ['общий.txt', 'changed', 'conflict'],
    ]);
    expect(office.undo(task, null)).toEqual({ ok: true, left: 1 });
    expect([read('старый.txt'), read('новый.txt'), read('общий.txt')]).toEqual(['было\r\nпривет', null, 'человек']);
    // What a command did stays, as the window says.
    expect(existsSync(at('команда.txt'))).toBe(true);
  });

  it('a patch that adds, changes, moves and deletes files is undone as a whole', async () => {
    const patch = ['*** Begin Patch', '*** Add File: новый.txt', '+x', '*** Update File: a.txt', '@@', '-один', '+два', '*** Update File: b.txt', '*** Move to: c.txt', '@@', '-b', '+c', '*** Delete File: d.txt', '*** End Patch'].join('\n');
    model.play({ tool: 'apply_patch', input: { patchText: patch } }, { text: 'Готово' });
    const task = give('edit', 'gpt-fake');
    for (const [name, text] of [['a.txt', 'один\n'], ['b.txt', 'b\n'], ['d.txt', 'd\n']] as const) put(name, text);
    await reach(task, 'done');
    expect(['новый.txt', 'a.txt', 'b.txt', 'c.txt', 'd.txt'].map(read)).toEqual(['x\n', 'два\n', null, 'c\n', null]);
    expect(office.changes(task).map(({ name, kind, state }) => [name, kind, state]).sort()).toEqual([
      ['a.txt', 'changed', 'ready'], ['b.txt', 'deleted', 'ready'], ['c.txt', 'new', 'ready'], ['d.txt', 'deleted', 'ready'], ['новый.txt', 'new', 'ready'],
    ]);
    expect(office.undo(task, null)).toEqual({ ok: true, left: 0 });
    expect(['новый.txt', 'a.txt', 'b.txt', 'c.txt', 'd.txt'].map(read)).toEqual([null, 'один\n', 'b\n', null, 'd\n']);
  });

  it('"do everything alone": an ordinary command runs at once, a dangerous one and a file with passwords ask', async () => {
    model.play(command('echo 1 > a.txt'), command('Remove-Item a.txt'), { tool: 'grep', input: { pattern: 'пароль' } }, { tool: 'read', input: { filePath: at('.env') } }, { text: 'Готово' });
    const task = give('all');
    put('.env', 'пароль=12345');
    for (const [kind, dangers] of [['command', ['delete']], ['search', []], ['secret', []]] as const) {
      await expect.poll(() => view(task).questions[0]?.kind, { timeout: 30_000 }).toBe(kind);
      const question = view(task).questions[0];
      expect(question).toMatchObject({ dangers, similar: null });
      expect(await office.answer(task, question?.id ?? '', 'similar', '')).toBe(false);
      expect(await office.answer(task, question?.id ?? '', 'no', '')).toBe(true);
    }
    await reach(task, 'done');
    expect(existsSync(at('a.txt'))).toBe(true);
    expect(answers(task)).toEqual(['no', 'no', 'no']);
    expect(model.requests.map(said).join('')).not.toContain('12345');
  });

  it('"ask about everything": after "and similar ones" the next edits do not ask', async () => {
    model.play(write('1.txt', '1'), write('2.txt', '2'), write('.env', '3'), { text: 'Готово' });
    const task = give('ask');
    await reach(task, 'waiting');
    expect(read('1.txt')).toBeNull();
    await office.answer(task, view(task).questions[0]?.id ?? '', 'similar', '');
    await expect.poll(() => view(task).questions[0]?.target, { timeout: 30_000 }).toBe('.env');
    expect([read('1.txt'), read('2.txt'), read('.env')]).toEqual(['1', '2', null]);
    await office.answer(task, view(task).questions[0]?.id ?? '', 'no', '');
    await reach(task, 'done');
    expect(read('.env')).toBeNull();
  });
});
