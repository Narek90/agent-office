import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join, parse } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Connections } from '../../src/core/connections/connections';
import { Office } from '../../src/core/office';
import { Store } from '../../src/core/store';
import { workerWords } from '../../src/main/worker-words';
import type { OfficeResult, TaskView, WorkerDraft } from '../../src/shared/office';
import { texts } from '../../src/shared/texts';
import { FakeEngine } from './fake-engine';

let root: string;
let data: string;
let engines: FakeEngine[];
let prepare: (engine: FakeEngine) => void;
let store: Store;
let connections: Connections;
let office: Office;

const words = workerWords(texts.ru.worker);
const saveConnections = (...models: string[]): void => {
  const model = (id: string) => ({ id, name: id, contextTokens: 100_000, outputTokens: 8_000, price: null });
  writeFileSync(join(data, 'connections.json'), JSON.stringify({ connections: [{
    id: 'c', service: 'other', name: 'x', address: 'http://127.0.0.1:9/v1', key: null, problem: null, checkedAt: '', suggested: {}, smallContext: null, models: models.map(model),
  }] }));
  connections = new Connections({ file: join(data, 'connections.json'), vault: { available: () => Promise.resolve(false), encrypt: (x) => Promise.resolve(x), decrypt: (x) => Promise.resolve(x) } });
};
const open = (limit = 3): void => {
  store = new Store(join(data, 'office.db'));
  office = new Office({
    store, connections, limit, copiesFolder: join(data, 'copies'), words: () => words, onChange: () => undefined,
    places: { home: homedir(), system: [process.env['SystemRoot'] ?? 'C:\\Windows'], own: [data] },
    createEngine: () => { const engine = new FakeEngine(); prepare(engine); engines.push(engine); return engine; },
  });
};

beforeEach(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), 'офис тест ')));
  data = join(root, 'данные');
  mkdirSync(data);
  engines = [];
  prepare = () => undefined;
  saveConnections('m', 'm2');
  open();
});
afterEach(async () => {
  await office.close();
  await rm(root, { recursive: true, force: true, maxRetries: 5 });
  vi.restoreAllMocks();
});

const ok = (result: OfficeResult): string => {
  if (!result.ok) throw new Error(result.problem);
  return result.id;
};
const draft = (changes: Partial<WorkerDraft> = {}): WorkerDraft =>
  ({ id: null, name: 'Вера', role: 'programmer', instruction: 'Ты программист.', connectionId: 'c', modelId: 'm', mode: 'ask', ...changes });
const hire = (changes: Partial<WorkerDraft> = {}): string => ok(office.saveWorker(draft(changes)));
const folder = (name: string): string => {
  const path = join(root, name);
  mkdirSync(path, { recursive: true });
  return ok(office.addProject(path));
};
const task = (id: string): TaskView => {
  const found = office.view().tasks.find((item) => item.id === id);
  if (!found) throw new Error('No task');
  return found;
};
const give = (workerId: string, projectId: string, text = 'Сделай'): string => ok(office.giveTask({ workerId, projectIds: [projectId], text }));
const engine = (): FakeEngine => {
  const last = engines.at(-1);
  if (!last) throw new Error('No engine');
  return last;
};
const state = (id: string, wanted: string) => vi.waitFor(() => { expect(task(id).state).toBe(wanted); });
/** The session in which a task with this text works. */
const session = (text: string): string => {
  const found = engine().sent.findLast((message) => message.text === text);
  if (!found) throw new Error('Not sent');
  return found.sessionId;
};
const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => undefined);

describe('workers', () => {
  it('hires, changes, fires and takes back, and remembers it after a restart', async () => {
    const id = hire();
    hire({ id, name: ' Вера П. ', mode: 'look' });
    expect(office.view().workers).toEqual([{ ...draft(), id, name: 'Вера П.', mode: 'look', fired: false }]);
    ok(office.fireWorker(id));
    await office.close();
    open();
    expect(office.view().workers).toMatchObject([{ id, fired: true }]);
    ok(office.returnWorker(id));
    expect(office.view().workers).toMatchObject([{ id, fired: false }]);
  });

  it('refuses a worker without a name or with an unknown model', () => {
    expect(office.saveWorker(draft({ name: '  ' }))).toEqual({ ok: false, problem: 'worker-name' });
    expect(office.saveWorker(draft({ modelId: 'gone' }))).toEqual({ ok: false, problem: 'worker-model' });
    expect(office.saveWorker(draft({ id: 'nobody' }))).toEqual({ ok: false, problem: 'unexpected' });
    expect(office.view().workers).toEqual([]);
  });

  it('firing stops the tasks but leaves the files; the task can go on after taking back', async () => {
    const worker = hire();
    const [a, b] = [folder('a'), folder('b')];
    writeFileSync(join(root, 'a', 'x.txt'), 'x');
    const first = give(worker, a, 'раз');
    const queued = give(worker, a, 'два');
    const other = give(hire({ name: 'Глеб' }), b, 'три');
    await state(first, 'working');
    await state(other, 'working');
    ok(office.fireWorker(worker));
    expect([task(first), task(queued)]).toMatchObject([{ state: 'stopped', reason: 'fired' }, { state: 'stopped', reason: 'fired' }]);
    expect(task(other).state).toBe('working');
    expect(engine().aborted).toEqual([session('раз')]);
    expect(readdirSync(join(root, 'a'))).toEqual(['x.txt']);
    expect(office.giveTask({ workerId: worker, projectIds: [a], text: 'x' })).toEqual({ ok: false, problem: 'worker-fired' });
    expect(office.continueTask(first, '')).toEqual({ ok: false, problem: 'worker-fired' });
    ok(office.returnWorker(worker));
    ok(office.continueTask(first, ''));
    await state(first, 'working');
  });
});

describe('projects', () => {
  it('adds a folder once, removes it from the program only, and finds it again', () => {
    const id = folder('Сайт пекарни');
    expect(office.view().projects).toEqual([{ id, name: 'Сайт пекарни', path: join(root, 'Сайт пекарни'), removed: false }]);
    expect(office.addProject(join(root, 'САЙТ ПЕКАРНИ'))).toEqual({ ok: false, problem: 'folder-already' });
    ok(office.removeProject(id));
    expect(existsSync(join(root, 'Сайт пекарни'))).toBe(true);
    expect(folder('Сайт пекарни')).toBe(id);
  });

  it.each([
    ['a disk', () => parse(root).root, 'folder-disk'],
    ['the personal folder', () => homedir(), 'folder-home'],
    ['the folder of all users', () => join(homedir(), '..'), 'folder-home'],
    ['Windows', () => join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32'), 'folder-system'],
    ['our own data', () => data, 'folder-system'],
    ['a folder above our data', () => root, 'folder-system'],
    ['a missing folder', () => join(root, 'нет'), 'folder-missing'],
    ['a file', () => join(data, 'connections.json'), 'folder-missing'],
  ])('refuses %s', (_name, path, problem) => {
    expect(office.addProject(path())).toEqual({ ok: false, problem });
  });

  it('refuses a folder with hidden code, also when it appears later', async () => {
    const id = folder('чужая');
    writeFileSync(join(root, 'чужая', 'opencode.json'), '{}');
    const stopped = give(hire(), id);
    await state(stopped, 'error');
    expect(task(stopped).reason).toBe('folder-unsafe');
    expect(engines).toHaveLength(0);
    ok(office.removeProject(id));
    expect(office.addProject(join(root, 'чужая'))).toEqual({ ok: false, problem: 'folder-unsafe' });
  });

  it('explains a folder that has disappeared, and goes on when it is back', async () => {
    const id = folder('дом');
    renameSync(join(root, 'дом'), join(root, 'дача'));
    const lost = give(hire(), id, 'x');
    await state(lost, 'error');
    expect(task(lost).reason).toBe('folder-missing');
    renameSync(join(root, 'дача'), join(root, 'дом'));
    ok(office.continueTask(lost, 'и ещё y'));
    await state(lost, 'working');
    expect(engine().sent.at(-1)?.text).toBe('x\n\nи ещё y');
  });
});

describe('the queue', () => {
  it('one task in several folders becomes several tasks, no more than the limit at once', async () => {
    const worker = hire();
    const projects = ['a', 'b', 'c', 'd'].map(folder);
    ok(office.giveTask({ workerId: worker, projectIds: [...projects, projects[0] ?? ''], text: 'везде' }));
    const all = office.view().tasks;
    expect(all).toHaveLength(4);
    await vi.waitFor(() => { expect(engine().sent).toHaveLength(3); });
    expect(new Set(engine().sent.map(({ sessionId }) => sessionId)).size).toBe(3);
    expect(engines).toHaveLength(1);
    const waiting = office.view().tasks.filter((item) => item.state === 'queued');
    expect(waiting).toMatchObject([{ projectId: projects[3], wait: { kind: 'limit' } }]);
    engine().finish(engine().sent[0]?.sessionId ?? '');
    await vi.waitFor(() => { expect(engine().sent).toHaveLength(4); });
    office.setLimit(1);
    expect(office.view().tasks.filter((item) => item.state === 'working')).toHaveLength(3);
  });

  it('two workers do not change one folder at once, readers do not wait', async () => {
    const project = folder('a');
    const inner = folder('a/внутри');
    const first = give(hire(), project, 'раз');
    const second = give(hire({ name: 'Глеб' }), project, 'два');
    const nested = give(hire({ name: 'Ася' }), inner, 'внутри');
    const reader = give(hire({ name: 'Тимур', mode: 'look' }), project, 'смотрю');
    await state(first, 'working');
    await state(reader, 'working');
    expect(task(second)).toMatchObject({ state: 'queued', wait: { kind: 'folder', taskId: first } });
    expect(task(nested)).toMatchObject({ state: 'queued', wait: { kind: 'folder', taskId: first } });
    engine().finish(session('раз'));
    await state(second, 'working');
    expect(task(first).state).toBe('done');
    expect(task(nested)).toMatchObject({ state: 'queued', wait: { kind: 'folder', taskId: second } });
  });

  it('keeps the folder until the engine has really stopped the old task', async () => {
    let free = (): void => undefined;
    prepare = (created) => { created.abortGate = new Promise((done) => { free = done; }); };
    const project = folder('a');
    const worker = hire();
    const first = give(worker, project, 'раз');
    const second = give(worker, project, 'два');
    await state(first, 'working');
    ok(office.stopTask(first));
    expect(task(first)).toMatchObject({ state: 'stopped', reason: 'by-you' });
    await new Promise((done) => { setTimeout(done, 30); });
    expect(task(second).state).toBe('queued');
    free();
    await state(second, 'working');
  });

  it.each(['startGate', 'createGate', 'sendGate'] as const)('can be stopped and continued while it is getting ready (%s)', async (gate) => {
    let free = (): void => undefined;
    prepare = (created) => { created[gate] = new Promise((done) => { free = done; }); };
    const id = give(hire(), folder('a'), 'раз');
    await vi.waitFor(() => { expect(engines).toHaveLength(1); });
    await new Promise((done) => { setTimeout(done, 20); });
    ok(office.stopTask(id));
    ok(office.continueTask(id, 'и два'));
    expect(task(id).state).toBe('queued');
    free();
    await state(id, 'working');
    // Nothing the person wrote is lost.
    const received = engine().sent.map(({ text }) => text).join('\n');
    expect(received).toContain('раз');
    expect(received).toContain('и два');
    engine().finish(engine().sent.at(-1)?.sessionId ?? '');
    await state(id, 'done');
  });

  it('refuses an empty task and a task without folders', () => {
    const worker = hire();
    expect(office.giveTask({ workerId: worker, projectIds: [folder('a')], text: ' \n' })).toEqual({ ok: false, problem: 'task-text' });
    expect(office.giveTask({ workerId: worker, projectIds: [], text: 'x' })).toEqual({ ok: false, problem: 'task-folder' });
    expect(office.giveTask({ workerId: worker, projectIds: ['нет'], text: 'x' })).toEqual({ ok: false, problem: 'unexpected' });
    expect(office.view().tasks).toEqual([]);
  });

  it('starts the engine again for a new model only when nobody works', async () => {
    const worker = hire();
    const first = give(worker, folder('a'), 'раз');
    await state(first, 'working');
    saveConnections('m', 'm2', 'm3');
    const renewed = connections;
    vi.spyOn(connections, 'list');
    (office as unknown as { options: { connections: Connections }; room: { connections: Connections } }).options.connections = renewed;
    (office as unknown as { room: { connections: Connections } }).room.connections = renewed;
    const second = give(hire({ name: 'Новая', modelId: 'm3' }), folder('b'), 'два');
    const third = give(worker, folder('c'), 'три');
    await state(third, 'working');
    expect(task(second)).toMatchObject({ state: 'queued', wait: { kind: 'engine' } });
    engine().finish(session('раз'));
    engine().finish(session('три'));
    await state(second, 'working');
    expect(engines.map((item) => item.state)).toEqual(['stopped', 'started']);
  });
});

describe('the conversation', () => {
  it('continues in the same session with the instruction of the worker', async () => {
    const id = give(hire(), folder('a'), 'Первая строка\nвторая');
    expect(task(id).title).toBe('Первая строка');
    await state(id, 'working');
    const first = engine().sent[0];
    expect(first?.instruction).toContain('Ты программист.');
    expect(first?.instruction).toContain('Вера');
    engine().emit({ type: 'tool', sessionId: first?.sessionId ?? '', callId: 't1', tool: 'read', status: 'running', input: { filePath: join(root, 'a', 'x.txt'), content: 'тайна' } });
    expect(task(id).action).toEqual({ tool: 'read', target: 'x.txt' });
    engine().finish(first?.sessionId ?? '', 'Отчёт');
    await state(id, 'done');
    expect(office.continueTask(id, ' ')).toEqual({ ok: false, problem: 'task-text' });
    ok(office.continueTask(id, 'Короче'));
    await state(id, 'working');
    // Late news about the previous message must not end the new one.
    expect(engine().sent[1]).toMatchObject({ sessionId: first?.sessionId, text: 'Короче' });
    expect(office.details(id)?.entries.map((entry) => ('text' in entry ? [entry.kind, entry.text] : [entry.kind]))).toEqual([
      ['you', 'Первая строка\nвторая'], ['action'], ['worker', 'Отчёт'], ['you', 'Короче'],
    ]);
    expect(JSON.stringify(office.details(id))).not.toContain('тайна');
  });

  it('a late "idle" does not end a message that has not begun', async () => {
    const id = give(hire(), folder('a'), 'раз');
    await state(id, 'working');
    const sessionId = session('раз');
    engine().finish(sessionId);
    let free = (): void => undefined;
    engine().sendGate = new Promise((done) => { free = done; });
    ok(office.continueTask(id, 'два'));
    await state(id, 'starting');
    engine().emit({ type: 'status', sessionId, status: 'idle' });
    expect(task(id).state).toBe('starting');
    free();
    await state(id, 'working');
  });

  it('tells the conversation again when the engine has lost it', async () => {
    const id = give(hire(), folder('a'), 'Посчитай');
    await state(id, 'working');
    const old = session('Посчитай');
    engine().finish(old, 'Вышло 7');
    engine().lost.add(old);
    ok(office.continueTask(id, 'А теперь дважды'));
    await state(id, 'working');
    const last = engine().sent.at(-1);
    expect(last?.sessionId).not.toBe(old);
    for (const part of ['Посчитай', 'Вышло 7', 'А теперь дважды']) expect(last?.text).toContain(part);
  });

  it.each([
    [401, 'bad', 'key-refused'], [400, 'Your credit balance is too low', 'no-money'], [429, 'slow down', 'busy'],
    [502, 'The model service is not reachable', 'no-internet'], [529, 'overloaded', 'service-down'], [400, 'странно', 'model-error'],
  ])('explains an error of the service: %i %s', async (statusCode, message, reason) => {
    const id = give(hire(), folder('a'));
    await state(id, 'working');
    const sessionId = session('Сделай');
    engine().emit({ type: 'error', sessionId, kind: 'model', message, statusCode });
    engine().emit({ type: 'status', sessionId, status: 'idle' });
    expect(task(id)).toMatchObject({ state: 'error', reason, detail: message });
    ok(office.continueTask(id, ''));
    await vi.waitFor(() => { expect(engine().sent.at(-1)?.text).toBe(texts.ru.worker.goOn); });
  });
});

describe('questions', () => {
  const edit = (path: string) => ({ filepath: path, diff: '-старое\n+новое' });

  it('copies the file before the consent reaches the engine', async () => {
    const id = give(hire(), folder('a'));
    await state(id, 'working');
    const file = join(root, 'a', 'x.txt');
    writeFileSync(file, 'старое');
    const s = session('Сделай');
    engine().ask(s, 'q1', 'edit', edit(file));
    engine().ask(s, 'q2', 'bash', { command: 'npm test' });
    expect(task(id)).toMatchObject({ state: 'waiting', questions: [{ id: 'q1', kind: 'edit', target: 'x.txt', diff: '-старое\n+новое' }, { id: 'q2', kind: 'command', target: 'npm test' }] });
    const answer = vi.spyOn(engine(), 'answerPermission').mockImplementation(() => {
      expect(readFileSync(store.copies(id)[0]?.copy ?? '', 'utf8')).toBe('старое');
      return Promise.resolve();
    });
    // A double click is one answer.
    expect(await Promise.all([office.answer(id, 'q1', true, ''), office.answer(id, 'q1', true, '')])).toEqual([true, false]);
    expect(answer).toHaveBeenCalledExactlyOnceWith('q1', 'once', expect.any(String));
    expect(task(id).state).toBe('waiting');
    await office.answer(id, 'q2', false, 'Не надо');
    expect(answer).toHaveBeenLastCalledWith('q2', 'reject', 'Не надо');
    expect(task(id).state).toBe('working');
    expect(await office.answer(id, 'q2', true, '')).toBe(false);
  });

  it('remembers that a file is new, and copies all files of a patch', async () => {
    const id = give(hire(), folder('a'));
    await state(id, 'working');
    const [old, fresh, moved] = ['old.txt', 'new.txt', 'moved.txt'].map((name) => join(root, 'a', name)) as [string, string, string];
    writeFileSync(old, 'o');
    engine().ask(session('Сделай'), 'q', 'edit', { files: [{ filePath: fresh }, { filePath: old, movePath: moved }], diff: '' });
    expect(task(id).questions[0]?.target).toBe('new.txt\nold.txt\nmoved.txt');
    await office.answer(id, 'q', true, '');
    expect(store.copies(id).map(({ path, copy }) => [path, copy !== null])).toEqual([[fresh, false], [old, true], [moved, false]]);
  });

  it('refuses the edit when there is no copy', async () => {
    quiet();
    const id = give(hire(), folder('a'));
    await state(id, 'working');
    const s = session('Сделай');
    mkdirSync(join(root, 'a', 'папка'));
    engine().ask(s, 'q1', 'edit', edit(join(root, 'a', 'папка')));
    await office.answer(id, 'q1', true, '');
    // The engine named no full path, so it is not known what to copy.
    engine().ask(s, 'q2', 'edit', edit('x.txt'));
    await office.answer(id, 'q2', true, '');
    expect(engine().answers.map(({ decision }) => decision)).toEqual(['reject', 'reject']);
    expect(office.details(id)?.entries.filter(({ kind }) => kind === 'answer')).toMatchObject([{ answer: 'no-copy' }, { answer: 'no-copy' }]);
  });

  it('a worker who only looks is refused without a question, but may ask for a website', async () => {
    const id = give(hire({ mode: 'look' }), folder('a'));
    await state(id, 'working');
    const s = session('Сделай');
    engine().ask(s, 'q1', 'edit', edit(join(root, 'a', 'x.txt')));
    engine().ask(s, 'q2', 'bash', { command: 'del x' });
    engine().ask(s, 'q3', 'webfetch', { url: 'https://example.com' });
    await vi.waitFor(() => { expect(engine().answers.map(({ id: q, decision }) => [q, decision])).toEqual([['q1', 'reject'], ['q2', 'reject']]); });
    expect(task(id)).toMatchObject({ state: 'waiting', questions: [{ kind: 'site', target: 'https://example.com' }] });
  });

  it('changing the rights of a worker does not change a running task', async () => {
    const worker = hire({ mode: 'look' });
    const id = give(worker, folder('a'));
    await state(id, 'working');
    hire({ id: worker, mode: 'ask' });
    engine().ask(session('Сделай'), 'q', 'bash', { command: 'x' });
    expect(engine().answers).toMatchObject([{ id: 'q', decision: 'reject' }]);
  });

  it.each([
    ['settings of the engine', 'edit', () => edit(join(root, 'a', 'opencode.json'))],
    ['add-ons of the engine', 'edit', () => edit(join(root, 'a', '.opencode', 'plugin', 'x.js'))],
    ['our own data', 'edit', () => edit(join(data, 'connections.json'))],
    ['reading our own data', 'external_directory', () => ({ filepath: join(data, 'connections.json'), parentDir: data })],
  ])('never even asks about %s', async (_name, action, details) => {
    const id = give(hire(), folder('a'));
    await state(id, 'working');
    engine().ask(session('Сделай'), 'q', action, details());
    expect(engine().answers).toMatchObject([{ id: 'q', decision: 'reject' }]);
    expect(task(id)).toMatchObject({ state: 'working', questions: [] });
  });
});

describe('interruptions', () => {
  it('closing the program loses nothing, and nothing starts by itself', async () => {
    const worker = hire();
    const project = folder('a');
    const [first, second] = [give(worker, project, 'раз'), give(worker, project, 'два')];
    await state(first, 'working');
    const s = session('раз');
    engine().emit({ type: 'text', sessionId: s, partId: 'p', text: 'Половина' });
    await office.close();
    expect(engines[0]?.state).toBe('stopped');

    open();
    expect([task(first), task(second)]).toMatchObject([{ state: 'stopped', reason: 'app-closed' }, { state: 'stopped', reason: 'app-closed' }]);
    expect(office.details(first)?.entries.at(-1)).toMatchObject({ kind: 'worker', text: 'Половина' });
    await new Promise((done) => { setTimeout(done, 30); });
    expect(engines).toHaveLength(1);

    ok(office.continueInterrupted());
    await state(first, 'working');
    expect(engine().sent).toMatchObject([{ sessionId: s, text: texts.ru.worker.goOn }]);
    engine().finish(s);
    await state(second, 'working');
    expect(engine().sent.at(-1)?.text).toBe('два');
  });

  it('a killed program leaves tasks that can be continued', async () => {
    const id = give(hire(), folder('a'), 'раз');
    await state(id, 'working');
    const killed = office;
    open();
    expect(task(id)).toMatchObject({ state: 'stopped', reason: 'app-closed' });
    await killed.close();
  });

  it('a crash of the engine interrupts its tasks; a queued one starts when it is back', async () => {
    const worker = hire();
    const project = folder('a');
    const [first, second] = [give(worker, project, 'раз'), give(worker, project, 'два')];
    await state(first, 'working');
    engine().emit({ type: 'engine', state: 'restarting', reason: 'crash' });
    expect(task(first)).toMatchObject({ state: 'stopped', reason: 'engine-crashed' });
    expect(task(second).state).toBe('starting');
    await new Promise((done) => { setTimeout(done, 20); });
    expect(engine().sent).toHaveLength(1);
    engine().emit({ type: 'engine', state: 'ready' });
    await state(second, 'working');
    expect(engines).toHaveLength(1);
  });

  it('tells when the engine cannot start, and tries again for the next task', async () => {
    quiet();
    prepare = (created) => { created.startGate = Promise.reject(new Error('no file')); created.startGate.catch(() => undefined); };
    const worker = hire();
    const project = folder('a');
    const first = give(worker, project);
    await state(first, 'error');
    expect(task(first).reason).toBe('engine-failed');
    prepare = () => undefined;
    ok(office.continueTask(first, ''));
    await state(first, 'working');
  });

  it('closes also while the engine is still starting', async () => {
    let free = (): void => undefined;
    prepare = (created) => { created.startGate = new Promise((done) => { free = done; }); };
    const id = give(hire(), folder('a'));
    await vi.waitFor(() => { expect(engines).toHaveLength(1); });
    const closed = office.close();
    free();
    await closed;
    open();
    expect(task(id)).toMatchObject({ state: 'stopped', reason: 'app-closed' });
  });
});

describe('storage', () => {
  it('a full disk refuses new tasks and does not break the running ones', async () => {
    const silent = quiet();
    const worker = hire();
    const id = give(worker, folder('a'), 'раз');
    await state(id, 'working');
    vi.spyOn(store, 'saveTask').mockImplementation(() => { throw new Error('database or disk is full'); });
    expect(office.giveTask({ workerId: worker, projectIds: [office.view().projects[0]?.id ?? ''], text: 'x' })).toEqual({ ok: false, problem: 'not-saved' });
    expect(office.view().tasks).toHaveLength(1);
    engine().finish(session('раз'));
    expect(task(id).state).toBe('done');
    expect(silent).toHaveBeenCalled();
  });

  it('puts a damaged file aside and starts again, but does not touch data of a newer version', async () => {
    const file = join(data, 'x.db');
    writeFileSync(file, 'это не база данных, а что-то совсем другое '.repeat(200));
    const fresh = new Store(file);
    expect(fresh.workers()).toEqual([]);
    fresh.close();
    expect(readdirSync(data).some((name) => name.startsWith('x.db.damaged-'))).toBe(true);
    const { DatabaseSync } = await import('node:sqlite');
    const newer = new DatabaseSync(file);
    newer.exec('PRAGMA user_version = 99');
    newer.close();
    expect(() => new Store(file)).toThrow('newer version');
    expect(readdirSync(data).filter((name) => name.startsWith('x.db'))).toHaveLength(2);
  });
});
