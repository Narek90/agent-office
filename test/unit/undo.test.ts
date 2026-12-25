import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Store } from '../../src/core/store';
import { data, engine, folder, give, hire, office, ok, open, quiet, root, session, state, store, task } from './office-setup';

let place: string;
let project: string;
beforeEach(() => {
  project = folder('Проект');
  place = join(root, 'Проект');
});
const at = (name: string): string => join(place, name);
const put = (name: string, text: string): void => { writeFileSync(at(name), text); };
const read = (name: string): string => readFileSync(at(name), 'utf8');
let steps = 0;
const done = (s: string, callId: string, status: 'completed' | 'error' = 'completed'): void => { engine().emit({ type: 'tool', sessionId: s, callId, tool: 'edit', status, input: {} }); };
/** The engine asks for an edit; the worker may do it, does it and tells so. */
const edit = (s: string, names: string[], change: () => void): void => {
  const callId = `call-${String(++steps)}`;
  engine().ask(s, callId, 'edit', { files: names.map((name) => ({ filePath: at(name) })) });
  expect(engine().answers.at(-1)).toMatchObject({ id: callId, decision: 'once' });
  change();
  done(s, callId);
};
const begin = async (text = 'Сделай'): Promise<{ id: string; s: string }> => {
  const id = give(hire({ mode: 'edit' }), project, text);
  await state(id, 'working');
  return { id, s: session(text) };
};
const end = async (id: string, s: string): Promise<void> => { engine().finish(s); await state(id, 'done'); };
const states = (id: string) => office.changes(id).map(({ name, kind, state: found }) => [name, kind, found]);

describe('undoing edits', () => {
  it('puts back a changed, a new and a deleted file without asking about the edits', async () => {
    put('старый.txt', 'было');
    put('лишний.txt', 'нужное');
    const { id, s } = await begin();
    edit(s, ['старый.txt'], () => { put('старый.txt', 'раз'); });
    edit(s, ['старый.txt'], () => { put('старый.txt', 'два'); });
    edit(s, ['новый.txt', 'лишний.txt'], () => { put('новый.txt', 'x'); unlinkSync(at('лишний.txt')); });
    expect(office.undo(id, null)).toEqual({ ok: false, problem: 'undo-running' });
    await end(id, s);
    expect(states(id)).toEqual([['старый.txt', 'changed', 'ready'], ['новый.txt', 'new', 'ready'], ['лишний.txt', 'deleted', 'ready']]);
    expect(office.undo(id, null)).toEqual({ ok: true, left: 0 });
    expect([read('старый.txt'), read('лишний.txt'), existsSync(at('новый.txt'))]).toEqual(['было', 'нужное', false]);
    expect(states(id)).toEqual([]);
    expect(office.details(id)?.entries.at(-1)).toMatchObject({ kind: 'undone', files: ['старый.txt', 'новый.txt', 'лишний.txt'] });

    // The worker learns about it, once, and new edits can be undone again.
    ok(office.continueTask(id, 'Ещё раз'));
    await state(id, 'working');
    expect(engine().sent.at(-1)?.text).toMatch(/старый\.txt[\s\S]*Ещё раз/);
    edit(s, ['старый.txt'], () => { put('старый.txt', 'три'); });
    await end(id, s);
    expect(office.undo(id, null)).toEqual({ ok: true, left: 0 });
    expect(read('старый.txt')).toBe('было');
    ok(office.continueTask(id, 'И ещё'));
    ok(office.stopTask(id));
  });

  it('leaves a file that somebody changed later, and puts it back only by name, keeping the present version', async () => {
    put('a.txt', 'a0');
    put('b.txt', 'b0');
    const { id, s } = await begin();
    edit(s, ['a.txt', 'b.txt'], () => { put('a.txt', 'a1'); put('b.txt', 'b1'); });
    await end(id, s);
    put('a.txt', 'моё');
    expect(states(id)).toEqual([['a.txt', 'changed', 'conflict'], ['b.txt', 'changed', 'ready']]);
    expect(office.undo(id, null)).toEqual({ ok: true, left: 1 });
    expect([read('a.txt'), read('b.txt')]).toEqual(['моё', 'b0']);
    expect(states(id)).toEqual([['a.txt', 'changed', 'conflict']]);
    // Only files of this task are accepted.
    expect(office.undo(id, at('b.txt'))).toEqual({ ok: false, problem: 'unexpected' });
    expect(office.undo(id, at('a.txt'))).toEqual({ ok: true, left: 0 });
    expect([read('a.txt'), read('a (до отмены).txt')]).toEqual(['a0', 'моё']);
  });

  it.each<[string, () => void, string]>([
    ['a person between two edits', () => { put('x.txt', 'человек'); }, 'conflict'],
    ['nobody', () => undefined, 'ready'],
  ])('notices %s', async (_name, between, expected) => {
    put('x.txt', '0');
    const { id, s } = await begin();
    edit(s, ['x.txt'], () => { put('x.txt', '1'); });
    between();
    edit(s, ['x.txt'], () => { put('x.txt', '2'); });
    await end(id, s);
    expect(states(id)).toEqual([['x.txt', 'changed', expected]]);
  });

  it('notices that somebody changed a new file, brought back a deleted one, or removed a changed one', async () => {
    put('del.txt', '0');
    put('gone.txt', '0');
    const { id, s } = await begin();
    edit(s, ['new.txt', 'del.txt', 'gone.txt'], () => { put('new.txt', '1'); unlinkSync(at('del.txt')); put('gone.txt', '1'); });
    await end(id, s);
    put('new.txt', 'моё');
    put('del.txt', 'моё');
    unlinkSync(at('gone.txt'));
    expect(states(id).map(([, , found]) => found)).toEqual(['conflict', 'conflict', 'conflict']);
    expect(office.undo(id, null)).toEqual({ ok: true, left: 3 });
    expect([read('new.txt'), read('del.txt'), existsSync(at('gone.txt'))]).toEqual(['моё', 'моё', false]);
    expect(office.undo(id, at('new.txt'))).toEqual({ ok: true, left: 0 });
    expect([existsSync(at('new.txt')), read('new (до отмены).txt')]).toEqual([false, 'моё']);
    expect(office.undo(id, at('gone.txt'))).toEqual({ ok: true, left: 0 });
    expect(read('gone.txt')).toBe('0');
  });

  it('does not touch a file that is already as before, and one whose edit did not happen', async () => {
    put('x.txt', '0');
    put('y.txt', '0');
    const { id, s } = await begin();
    edit(s, ['x.txt'], () => { put('x.txt', '1'); });
    engine().ask(s, 'failed', 'edit', { filepath: at('y.txt') });
    done(s, 'failed', 'error');
    await end(id, s);
    put('x.txt', '0');
    expect(states(id).map(([, , found]) => found)).toEqual(['same', 'same']);
    expect(office.undo(id, null)).toEqual({ ok: true, left: 0 });
    expect(office.details(id)?.entries.some(({ kind }) => kind === 'undone')).toBe(false);
  });

  it('knows the result of an edit that ends after "stop"; without it the person decides', async () => {
    const { id, s } = await begin();
    let free = (): void => undefined;
    engine().abortGate = new Promise((resolve) => { free = resolve; });
    engine().ask(s, 'one', 'edit', { filepath: at('one.txt') });
    engine().ask(s, 'two', 'edit', { filepath: at('two.txt') });
    ok(office.stopTask(id));
    expect(office.undo(id, null)).toEqual({ ok: false, problem: 'undo-running' });
    put('one.txt', '1');
    put('two.txt', '1');
    done(s, 'one');
    free();
    await vi.waitFor(() => { expect(office.undo(id, null)).toEqual({ ok: true, left: 1 }); });
    expect([existsSync(at('one.txt')), existsSync(at('two.txt'))]).toEqual([false, true]);
  });

  it('waits for another worker in the folder, and works after a restart', async () => {
    const { id, s } = await begin('раз');
    edit(s, ['x.txt'], () => { put('x.txt', '1'); });
    await end(id, s);
    const other = await begin('два');
    expect(office.undo(id, null)).toEqual({ ok: false, problem: 'undo-busy' });
    await end(other.id, other.s);
    await office.close();
    open();
    expect(office.undo(id, null)).toEqual({ ok: true, left: 0 });
    expect(existsSync(at('x.txt'))).toBe(false);
  });

  it('says so when the copy is gone or spoiled, and when the folder is not there', async () => {
    put('x.txt', '0');
    const { id, s } = await begin();
    edit(s, ['x.txt'], () => { put('x.txt', '1'); });
    await end(id, s);
    renameSync(place, `${place} 2`);
    expect(office.undo(id, null)).toEqual({ ok: false, problem: 'folder-missing' });
    renameSync(`${place} 2`, place);
    writeFileSync(store.copies(id)[0]?.copy ?? '', 'испорчено');
    expect(states(id)).toEqual([['x.txt', 'changed', 'no-copy']]);
    expect(office.undo(id, null)).toEqual({ ok: true, left: 1 });
    expect(office.undo(id, at('x.txt'))).toEqual({ ok: true, left: 1 });
    expect(read('x.txt')).toBe('1');
  });

  it('puts back what it can, and the rest later', async () => {
    quiet();
    put('a.txt', '0');
    put('b.txt', '0');
    const { id, s } = await begin();
    edit(s, ['a.txt', 'b.txt'], () => { put('a.txt', '1'); put('b.txt', '1'); });
    await end(id, s);
    const save = vi.spyOn(store, 'markUndone').mockImplementationOnce(() => { throw new Error('disk is full'); });
    expect(office.undo(id, null)).toEqual({ ok: false, problem: 'undo-failed' });
    save.mockRestore();
    expect(states(id)).toEqual([['a.txt', 'changed', 'same']]);
    expect(office.undo(id, null)).toEqual({ ok: true, left: 0 });
    expect([read('a.txt'), read('b.txt')]).toEqual(['0', '0']);
  });

  it('brings back a file together with its removed folder', async () => {
    mkdirSync(at('sub'));
    put('sub/x.txt', '0');
    const { id, s } = await begin();
    edit(s, ['sub/x.txt'], () => { unlinkSync(at('sub/x.txt')); });
    await end(id, s);
    rmdirSync(at('sub'));
    expect(existsSync(at('sub'))).toBe(false);
    expect(office.undo(id, null)).toEqual({ ok: true, left: 0 });
    expect(read('sub/x.txt')).toBe('0');
  });
});

describe('answers', () => {
  it('"and similar ones" is remembered for this task only, also after a restart', async () => {
    const worker = hire({ mode: 'ask' });
    const id = give(worker, project, 'раз');
    await state(id, 'working');
    let s = session('раз');
    for (const [q, name] of [['q1', 'a'], ['q2', 'b'], ['q3', '.env']] as const) engine().ask(s, q, 'edit', { filepath: at(name) });
    engine().ask(s, 'q4', 'bash', { command: 'npm test' });
    expect(await office.answer(id, 'q1', 'similar', '')).toBe(true);
    // The second one was similar and has not waited for its own answer.
    expect(engine().answers.map(({ id: q, decision }) => [q, decision])).toEqual([['q1', 'once'], ['q2', 'once']]);
    expect(task(id).questions.map(({ id: q }) => q)).toEqual(['q3', 'q4']);
    await office.close();
    open();
    ok(office.continueTask(id, 'дальше'));
    await state(id, 'working');
    s = engine().sent.at(-1)?.sessionId ?? '';
    engine().ask(s, 'q5', 'edit', { filepath: at('c') });
    await vi.waitFor(() => { expect(engine().answers).toMatchObject([{ id: 'q5', decision: 'once' }]); });
    engine().finish(s);
    const next = give(worker, project, 'два');
    await state(next, 'working');
    engine().ask(session('два'), 'q6', 'edit', { filepath: at('c') });
    expect(task(next)).toMatchObject({ state: 'waiting', questions: [{ id: 'q6' }] });
  });

  it('a dangerous command always asks, with the words of the worker, and never accepts "similar"', async () => {
    const id = give(hire({ mode: 'all' }), project);
    await state(id, 'working');
    const s = session('Сделай');
    engine().emit({ type: 'tool', sessionId: s, callId: 'q2', tool: 'bash', status: 'running', input: { command: 'git push', description: 'Отправляю' } });
    engine().ask(s, 'q1', 'bash', { command: 'npm test' });
    engine().ask(s, 'q2', 'bash', { command: 'git push' });
    await vi.waitFor(() => { expect(engine().answers).toMatchObject([{ id: 'q1', decision: 'once' }]); });
    expect(task(id).questions).toMatchObject([{ id: 'q2', dangers: ['send'], similar: null, why: 'Отправляю' }]);
    expect(await office.answer(id, 'q2', 'similar', '')).toBe(false);
    expect(await office.answer(id, 'q2', 'no', 'Не отправляй')).toBe(true);
    expect(engine().answers.at(-1)).toEqual({ id: 'q2', decision: 'reject', message: 'Не отправляй' });
  });

  it('searching asks only when there are files with passwords', async () => {
    put('x.txt', '');
    const { id, s } = await begin();
    engine().ask(s, 'q1', 'grep', { pattern: 'x' });
    await vi.waitFor(() => { expect(engine().answers).toMatchObject([{ id: 'q1', decision: 'once' }]); });
    put('.env', '');
    engine().ask(s, 'q2', 'grep', { pattern: 'x' });
    await vi.waitFor(() => { expect(task(id).questions).toMatchObject([{ id: 'q2', kind: 'search' }]); });
  });
});

it('the data of the previous version is kept, and its edits are not undone blindly', () => {
  const file = join(data, 'old.db');
  const copy = join(data, 'copy');
  writeFileSync(copy, 'x');
  const old = new DatabaseSync(file);
  old.exec(`CREATE TABLE workers (id TEXT PRIMARY KEY, data TEXT NOT NULL); CREATE TABLE projects (id TEXT PRIMARY KEY, data TEXT NOT NULL); CREATE TABLE tasks (id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE entries (position INTEGER PRIMARY KEY, task_id TEXT NOT NULL, key TEXT NOT NULL, data TEXT NOT NULL, UNIQUE (task_id, key));
    CREATE TABLE copies (position INTEGER PRIMARY KEY, task_id TEXT NOT NULL, path TEXT NOT NULL, copy TEXT, at TEXT NOT NULL); CREATE INDEX copies_of_task ON copies (task_id);
    INSERT INTO workers VALUES ('w', '{"id":"w"}'); PRAGMA user_version = 1;`);
  const add = old.prepare("INSERT INTO copies (task_id, path, copy, at) VALUES ('t', ?, ?, '')");
  add.run('a', copy);
  add.run('b', null);
  add.run('c', join(data, 'нет'));
  old.close();
  for (let time = 0; time < 2; time++) {
    const opened = new Store(file);
    expect(opened.workers()).toEqual([{ id: 'w' }]);
    expect(opened.copies('t').map(({ path, before, after }) => [path, before.length, after])).toEqual([['a', 64, null], ['b', 4, null], ['c', 7, null]]);
    opened.close();
  }
  expect(readdirSync(data).filter((name) => name.startsWith('old.db'))).toEqual(['old.db']);
});
