import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { namesIn, nextMove, readFixes, readPlan } from '../../src/core/team-work';
import type { Admission } from '../../src/proxy/model-proxy';
import type { TaskState } from '../../src/shared/office';
import type { TeamDraft, TeamPart, TeamStep, TeamWork } from '../../src/shared/team-work';
import { FakeModel } from '../fake-models/fake-model';
import { data, engine, folder, hire, news, office, ok, open, quiet, root, saveConnections, serveAt, state, task } from './office-setup';

const step = (changes: Partial<TeamStep> = {}): TeamStep =>
  ({ kind: 'part', workerId: 'w', title: 't', text: 'x', together: false, taskId: null, skipped: false, ...changes });

describe('the plan of the lead', () => {
  const workers = [{ id: 'a' }, { id: 'b' }];
  const plan = (...parts: unknown[]): string => `Вот план:\n\`\`\`json\n${JSON.stringify({ parts })}\n\`\`\``;

  it('is read from an answer, and the first part has nothing to go together with', () => {
    expect(readPlan(plan({ worker: 2, title: 'Правила', text: 'Напиши правила', together: true }, { worker: '1', title: '', text: 'Сделай игру', together: true }), workers)).toEqual([
      { workerId: 'b', title: 'Правила', text: 'Напиши правила', together: false }, { workerId: 'a', title: 'Сделай игру', text: 'Сделай игру', together: true },
    ]);
  });

  it('loses parts for unknown workers and without words, and is never too long', () => {
    const good = { worker: 1, title: 'т', text: 'x' };
    expect(readPlan(plan({ ...good, worker: 3 }, { ...good, worker: 0 }, { ...good, text: ' ' }, null, 'x', good), workers)).toHaveLength(1);
    expect(readPlan(plan(...Array.from({ length: 50 }, () => good)), workers)).toHaveLength(8);
    expect(readPlan(plan({ ...good, title: 'я'.repeat(9_000), text: 'я'.repeat(9_000) }), workers)[0]).toMatchObject({ title: 'я'.repeat(100), text: 'я'.repeat(5_000) });
  });

  it.each(['', 'Не могу.', '{"parts": "x"}', '{"parts": []}', '{"parts": [{"worker": 9, "text": "x"}]}'])('is refused when it has no parts: %s', (answer) => {
    expect(() => readPlan(answer, workers)).toThrow('no-answer');
  });

  it('is made from the names of files, without hidden and secret ones', () => {
    const place = join(root, 'имена');
    for (const name of ['src', '.git', 'node_modules']) {
      mkdirSync(join(place, name), { recursive: true });
      writeFileSync(join(place, name, 'a.txt'), '');
    }
    for (const name of ['.env', 'server.key', 'читай.md']) writeFileSync(join(place, name), '');
    expect(namesIn(place).sort()).toEqual(['src/a.txt', 'читай.md']);
    expect(namesIn(place, 1)).toHaveLength(1);
    expect(namesIn(join(root, 'нет'))).toEqual([]);
  });
});

describe('what the lead sends back', () => {
  it.each([
    ['Всё хорошо.', []],
    ['Есть ошибка.\nFIX 2: исправь меню в menu.js', [{ workerId: 'b', text: 'исправь меню в menu.js' }]],
    ['- **FIX 1:** цвет\n`FIX 1`: шрифт\n> FIX 2 : звук', [{ workerId: 'a', text: 'цвет\nшрифт' }, { workerId: 'b', text: 'звук' }]],
    ['FIX 7: нет такого\nFIX 1:\nСтроку FIX 1: внутри слов не считаем', []],
  ])('%j', (report, fixes) => { expect(readFixes(report, ['a', 'b'])).toEqual(fixes); });
});

describe('the next move of a team', () => {
  const move = (steps: TeamStep[], states: Record<string, TaskState | 'busy'> = {}, reads = false) => {
    const next = nextMove(steps, (id) => states[id] ?? 'error', () => reads);
    return next.kind === 'start' ? next.steps.map((one) => steps.indexOf(one)) : next.kind;
  };
  it('starts one part after another, and several only when they read', () => {
    const steps = [step({ together: true }), step({ together: true }), step({ together: true }), step()];
    expect(move(steps)).toEqual([0]);
    expect(move(steps, {}, true)).toEqual([0, 1, 2]);
    expect(move([step({ taskId: 'a' }), step()], { a: 'done' })).toEqual([1]);
    expect(move([step({ taskId: 'a' }), step({ skipped: true }), step()], { a: 'done' })).toEqual([2]);
  });
  it('waits for everybody, then stops when somebody has failed', () => {
    const steps = [step({ taskId: 'a' }), step({ taskId: 'b' }), step()];
    for (const other of ['queued', 'starting', 'working', 'waiting', 'busy'] as const) expect(move(steps, { a: 'error', b: other })).toBe('wait');
    expect(move(steps, { a: 'error', b: 'done' })).toBe('pause');
    expect(move(steps, { a: 'done', b: 'stopped' })).toBe('pause');
    expect(move([step({ taskId: 'a', skipped: true }), step({ taskId: 'b' })], { a: 'error', b: 'done' })).toBe('ended');
    expect(move([step({ skipped: true })])).toBe('ended');
  });
});

describe('the work of a team', () => {
  let place: string;
  let [vera, gleb, lead] = ['', '', ''];
  beforeEach(() => {
    [vera, gleb, lead] = [hire({ name: 'Вера' }), hire({ name: 'Глеб' }), hire({ name: 'Лида', mode: 'all' })];
    place = folder('игра');
  });
  const part = (workerId: string, title: string, changes: Partial<TeamPart> = {}): TeamPart => ({ workerId, title, text: `Сделай ${title}`, together: false, ...changes });
  const start = (changes: Partial<TeamDraft> = {}): string =>
    ok(office.startTeam({ projectId: place, leadId: lead, text: 'Сделайте игру', limit: null, parts: [part(vera, 'правила'), part(gleb, 'код')], ...changes }));
  const team = (id: string): TeamWork => {
    const found = office.view().teams.find((one) => one.id === id);
    if (!found) throw new Error('No team');
    return found;
  };
  const taskOf = (id: string, index: number): string => {
    const found = team(id).steps[index]?.taskId;
    if (!found) throw new Error(`Step ${String(index)} has not begun`);
    return found;
  };
  /** What the worker of this step has received, when it has. */
  const received = async (id: string, index: number) => {
    await vi.waitFor(() => { expect(task(taskOf(id, index)).state).toBe('working'); });
    const message = engine().sent.at(-1);
    if (!message) throw new Error('Not sent');
    return message;
  };
  const finish = async (id: string, index: number, words = 'Готово'): Promise<void> => {
    const { sessionId } = await received(id, index);
    engine().finish(sessionId, words);
    await state(taskOf(id, index), 'done');
  };
  const reach = (id: string, wanted: TeamWork['state'], problem: string | null = null) => vi.waitFor(() => { expect(team(id)).toMatchObject({ state: wanted, problem }); });
  const fail = async (id: string, index: number): Promise<void> => {
    const { sessionId } = await received(id, index);
    engine().emit({ type: 'error', sessionId, kind: 'model', message: 'x' });
    engine().emit({ type: 'status', sessionId, status: 'idle' });
    await state(taskOf(id, index), 'error');
  };

  it('goes part by part, tells each one its part and the reports before, and ends with the check of the lead', async () => {
    const id = start();
    const first = await received(id, 0);
    expect(first.text).toContain('Сделайте игру');
    expect(first.text).toContain('1. Вера: правила\n2. Глеб: код');
    expect(first.text).toContain('Сделай правила');
    expect(first.text).not.toContain('Сделай код');
    expect(office.view().tasks).toHaveLength(1);
    await finish(id, 0, 'Правила лежат в rules.md {goal}');
    const second = await received(id, 1);
    expect(second.text).toContain('Вера, правила:\nПравила лежат в rules.md {goal}');
    await finish(id, 1);
    const check = await received(id, 2);
    expect(check.text).toContain('1 = Вера, 2 = Глеб');
    // The lead may do everything otherwise, but here it only looks.
    expect(check.instruction).toContain('Тебе можно только смотреть');
    engine().ask(check.sessionId, 'q', 'edit', { filepath: join(root, 'игра', 'a.txt'), diff: '' });
    await vi.waitFor(() => { expect(engine().answers).toMatchObject([{ id: 'q', decision: 'reject' }]); });
    expect(news).toEqual([]);
    await finish(id, 2, 'Всё хорошо.');
    await reach(id, 'done');
    expect(team(id).steps).toHaveLength(3);
    expect(news).toEqual([['done', 'Лида', 'Сделайте игру']]);
    expect(office.view().tasks.every(({ teamId }) => teamId === id)).toBe(true);
  });

  it('repairs what the lead has found once, and never a second time', async () => {
    const id = start();
    await finish(id, 0);
    await finish(id, 1);
    await finish(id, 2, 'Почти.\nFIX 2: почини меню\nFIX 1: допиши правила');
    expect((await received(id, 3)).text).toContain('почини меню');
    expect(team(id).steps.slice(3)).toMatchObject([{ kind: 'fix', workerId: gleb }, { kind: 'fix', workerId: vera }]);
    await finish(id, 3);
    await finish(id, 4);
    await finish(id, 5, 'FIX 2: ещё раз');
    await reach(id, 'done');
    expect(team(id).steps.map(({ kind }) => kind)).toEqual(['part', 'part', 'check', 'fix', 'fix', 'final']);
  });

  it('parts that only read go together, others never do', async () => {
    const [one, two] = [hire({ name: 'А', mode: 'look' }), hire({ name: 'Б', mode: 'look' })];
    const id = start({ parts: [part(one, 'раз'), part(two, 'два', { together: true }), part(vera, 'три', { together: true })] });
    await vi.waitFor(() => { expect(engine().sent).toHaveLength(2); });
    expect(team(id).steps.map(({ taskId }) => taskId !== null)).toEqual([true, true, false]);
    for (const { sessionId } of [...engine().sent]) engine().finish(sessionId);
    await received(id, 2);
  });

  it('stops when a part fails, and goes on with the same part or without it', async () => {
    const id = start();
    await fail(id, 0);
    await reach(id, 'paused');
    expect(news.map(([kind]) => kind)).toEqual(['error']);
    expect(office.view().tasks).toHaveLength(1);
    ok(office.resumeTeam(id, false));
    expect(team(id).state).toBe('working');
    await fail(id, 0);
    await reach(id, 'paused');
    ok(office.resumeTeam(id, true));
    const second = await received(id, 1);
    expect(second.text).not.toContain('Отчёты команды');
    expect(team(id).steps[0]?.skipped).toBe(true);
    await finish(id, 1);
    await finish(id, 2);
    await reach(id, 'done');
    expect(office.resumeTeam(id, false)).toEqual({ ok: false, problem: 'unexpected' });
  });

  it('continuing the failed task by hand lets the team go on too', async () => {
    const id = start();
    await fail(id, 0);
    await reach(id, 'paused');
    ok(office.continueTask(taskOf(id, 0), ''));
    expect(team(id).state).toBe('working');
    await finish(id, 0);
    await received(id, 1);
  });

  it('is stopped by the person as a whole, and can go on later', async () => {
    const id = start();
    await received(id, 0);
    ok(office.stopTeam(id));
    await state(taskOf(id, 0), 'stopped');
    await vi.waitFor(() => { expect(engine().aborted).toHaveLength(1); });
    expect(office.view().tasks).toHaveLength(1);
    expect(team(id)).toMatchObject({ state: 'stopped', problem: null });
    ok(office.resumeTeam(id, false));
    await finish(id, 0);
    await received(id, 1);
  });

  it('after a restart waits for the person, also between two parts', async () => {
    const id = start();
    await received(id, 0);
    await office.close();
    open();
    expect(team(id)).toMatchObject({ state: 'paused', problem: null });
    expect(task(taskOf(id, 0))).toMatchObject({ state: 'stopped', reason: 'app-closed' });
    ok(office.continueInterrupted());
    await finish(id, 0);
    await received(id, 1);
  });

  it('asks the person when a worker is fired, a model is gone or a folder is removed', async () => {
    const id = start();
    await received(id, 0);
    ok(office.fireWorker(gleb));
    await finish(id, 0);
    await reach(id, 'paused', 'worker-fired');
    expect(news).toEqual([['error', 'Лида', 'Сделайте игру']]);
    ok(office.resumeTeam(id, false));
    await reach(id, 'paused', 'worker-fired');
    ok(office.resumeTeam(id, true));
    await received(id, 2);
    ok(office.removeProject(place));
    await reach(id, 'stopped', 'project-removed');
    expect(office.resumeTeam(id, false)).toEqual({ ok: false, problem: 'project-removed' });
  });

  it('a team without anything left to do is simply ready', async () => {
    const id = start({ parts: [part(vera, 'одно')] });
    await fail(id, 0);
    await reach(id, 'paused');
    ok(office.resumeTeam(id, true));
    await reach(id, 'done');
    expect(news.map(([kind]) => kind)).toEqual(['error']);
  });

  it('refuses a plan that cannot work', () => {
    const refused = (changes: Partial<TeamDraft>) => office.startTeam({ projectId: place, leadId: lead, text: 'x', limit: null, parts: [part(vera, 'а')], ...changes });
    expect(refused({ text: ' ' })).toEqual({ ok: false, problem: 'task-text' });
    expect(refused({ parts: [] })).toEqual({ ok: false, problem: 'team-part' });
    expect(refused({ parts: [part(vera, 'а', { text: ' ' })] })).toEqual({ ok: false, problem: 'team-part' });
    expect(refused({ parts: Array.from({ length: 13 }, () => part(vera, 'а')) })).toEqual({ ok: false, problem: 'team-part' });
    expect(refused({ parts: [part('нет', 'а')] })).toEqual({ ok: false, problem: 'unexpected' });
    ok(office.fireWorker(lead));
    expect(refused({})).toEqual({ ok: false, problem: 'worker-fired' });
    expect(office.view()).toMatchObject({ tasks: [], teams: [] });
  });

  it('nothing is started when it could not be saved', () => {
    quiet();
    const database = new DatabaseSync(join(data, 'office.db'));
    database.exec('DROP TABLE teams');
    database.close();
    expect(office.startTeam({ projectId: place, leadId: lead, text: 'x', limit: null, parts: [part(vera, 'а')] })).toEqual({ ok: false, problem: 'not-saved' });
    expect(office.view()).toMatchObject({ tasks: [], teams: [] });
  });
});

/** What the proxy asks the office before every request. */
const admit = (request: { sessionId: string | null; connectionId: string }) => (office as unknown as { admit: (request: object) => Admission }).admit(request);

describe('asking the lead and its money', () => {
  let service: FakeModel;
  let [paid, local, place] = ['', '', ''];
  beforeEach(async () => {
    service = new FakeModel('openai');
    await service.start();
    serveAt(service.baseUrl);
    saveConnections('paid', 'local');
    await office.close();
    open();
    paid = hire({ name: 'Вера', modelId: 'paid', instruction: 'Пишешь\nкод.' });
    local = hire({ name: 'Глеб', role: 'custom', position: 'Геймдизайнер', modelId: 'local', mode: 'look' });
    place = folder('игра');
    writeFileSync(join(root, 'игра', 'идея.md'), '');
  });
  afterEach(() => service.stop());
  const ask = (changes: object = {}) => office.planTeam({ projectId: place, leadId: paid, workerIds: [paid, local], text: ' Сделайте игру ', ...changes });
  const answer = { text: JSON.stringify({ parts: [{ worker: 2, title: 'Идея', text: 'Опиши' }, { worker: 1, title: 'Код', text: 'Напиши' }] }) };

  it('makes one request, starts nothing, and counts its money towards the day', async () => {
    service.usage = { input: 1_000, output: 1_000, cacheRead: 0, cacheWrite: 0 };
    service.play(answer);
    expect(await ask()).toEqual({ ok: true, parts: [{ workerId: local, title: 'Идея', text: 'Опиши', together: false }, { workerId: paid, title: 'Код', text: 'Напиши', together: false }] });
    expect(service.requests).toHaveLength(1);
    const messages = service.requests[0]?.body['messages'] as { content: string }[];
    expect(messages[1]?.content).toBe('Workers:\n1. Вера, Программист. Пишешь код.\n2. Глеб, Геймдизайнер (only reads). Ты программист.\n\nFiles in the folder:\nидея.md\n\nTask of the person:\nСделайте игру');
    expect(office.view()).toMatchObject({ tasks: [], teams: [], hiring: [], planning: [{ cost: 0.012 }] });
    office.setSpendingLimits({ dayMoney: 0.01, taskTokens: null });
    expect(await ask()).toEqual({ ok: false, problem: 'day-limit' });
  });

  it('stops at its own limit, in a part and between two parts, and may spend as much again when the person agrees', async () => {
    const id = ok(office.startTeam({ projectId: place, leadId: paid, text: 'Игра', limit: 0.01, parts: ['раз', 'два'].map((text) => ({ workerId: paid, title: text, text, together: false })) }));
    const now = () => office.view().teams[0];
    const taskId = (index: number): string => now()?.steps[index]?.taskId ?? '';
    const ask = (sessionId: string) => admit({ sessionId, connectionId: 'c' });
    const use = (sessionId: string, input: number): void => {
      const answer = ask(sessionId);
      if ('refuse' in answer) throw new Error(answer.refuse);
      answer.count({ tokens: { input, output: 0, cacheRead: 0, cacheWrite: 0 }, charged: null, estimated: false });
    };
    await state(taskId(0), 'working');
    const first = engine().sent.at(-1)?.sessionId ?? '';
    use(first, 5_000);
    expect(ask(first)).toHaveProperty('refuse');
    expect(task(taskId(0))).toMatchObject({ state: 'stopped', reason: 'team-limit' });
    await vi.waitFor(() => { expect(now()?.state).toBe('paused'); });
    ok(office.resumeTeam(id, false));
    await state(taskId(0), 'working');
    use(first, 5_000);
    // A finished answer is not lost, but the next part does not begin.
    engine().finish(first);
    await vi.waitFor(() => { expect(now()).toMatchObject({ state: 'paused', problem: 'team-limit' }); });
    expect(taskId(1)).toBe('');
    expect(news.map(([kind]) => kind)).toEqual(['limit', 'limit']);
    ok(office.resumeTeam(id, false));
    await state(taskId(1), 'working');
  });

  it('explains what is missing, and can be cancelled', async () => {
    expect(await ask({ text: ' ' })).toEqual({ ok: false, problem: 'task-text' });
    expect(await ask({ workerIds: [] })).toEqual({ ok: false, problem: 'team-workers' });
    service.play({ text: 'Не знаю' }, { hang: true });
    expect(await ask()).toEqual({ ok: false, problem: 'no-answer' });
    const asked = ask();
    await vi.waitFor(() => { expect(service.requests).toHaveLength(2); });
    office.cancelAsking();
    expect(await asked).toEqual({ ok: false, problem: null });
    ok(office.removeProject(place));
    expect(await ask()).toEqual({ ok: false, problem: 'project-removed' });
  });
});

it('a database of the version before gets a place for teams and keeps its tasks', async () => {
  const [worker, place] = [hire(), folder('старая')];
  const id = ok(office.giveTask({ workerId: worker, projectIds: [place], text: 'Старая задача' }));
  await state(id, 'working');
  await office.close();
  const database = new DatabaseSync(join(data, 'office.db'));
  database.exec('DROP TABLE teams; PRAGMA user_version = 3;');
  database.close();
  open();
  expect(office.view()).toMatchObject({ teams: [], tasks: [{ id, title: 'Старая задача' }] });
  ok(office.startTeam({ projectId: place, leadId: worker, text: 'x', limit: null, parts: [{ workerId: worker, title: '', text: 'Новая часть', together: false }] }));
  await office.close();
  open();
  expect(office.view().teams).toMatchObject([{ state: 'paused', steps: [{ title: 'Новая часть' }] }]);
});
