import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readProposal } from '../../src/core/hr';
import { dayOf } from '../../src/shared/spending';
import { FakeModel } from '../fake-models/fake-model';
import type { WorkerDraft } from '../../src/shared/office';
import { headOf, newcomer, type Rank, type StaffPlace } from '../../src/shared/structure';
import { draft, engines, hire, office, ok, open, saveConnections, serveAt } from './office-setup';

const good = {
  position: 'Юрист', summary: 'Читает договоры.', limits: '', compared: [{ name: 'Судебный юрист', text: 'Ищет слабые места.' }],
  stack: [{ name: 'Чек-лист', text: 'Ничего не забыть.' }], instruction: 'Ты юрист.', mode: 'look', level: 'strong',
  rank: 'specialist', managerId: null, why: '', company: [{ workerId: 'new', rank: 'specialist', managerId: null }],
};
const place = (workerId: string, managerId: string | null = null, rank: Rank = 'specialist'): StaffPlace => ({ workerId, rank, managerId });

describe('the proposal of the HR agent', () => {
  it('is found between other words and in a block of code', () => {
    expect(readProposal(`Вот:\n\`\`\`json\n${JSON.stringify(good)}\n\`\`\``, 'x', [])).toEqual(good);
  });

  it('never gives full freedom, and repairs what is wrong or missing', () => {
    expect(readProposal(JSON.stringify({ ...good, mode: 'all', level: 'best', position: 5, stack: 'много', compared: [null, { name: '' }, { name: 'А' }] }), 'юрист', []))
      .toEqual({ ...good, mode: 'ask', level: 'regular', position: 'юрист', stack: [], compared: [{ name: 'А', text: '' }] });
    const long = readProposal(JSON.stringify({ ...good, instruction: 'я'.repeat(50_000), stack: Array.from({ length: 99 }, () => good.stack[0]) }), 'x', []);
    expect([long.instruction.length, long.stack.length]).toEqual([8_000, 10]);
  });

  it.each(['', 'Не знаю такой профессии.', '{"position": "Юрист", "instr', '[]', '{"instruction": " "}'])('is refused without an instruction: %s', (answer) => {
    expect(() => readProposal(answer, 'x', [])).toThrow('no-answer');
  });
});

describe('the company as the HR agent sees it', () => {
  const staff = [place('a'), place('b', 'a'), place('c')];
  const read = (changes: object) => readProposal(JSON.stringify({ ...good, company: [], ...changes }), 'x', staff);

  it('names the overseer of the new worker, the leaders, and new places of the others', () => {
    expect(read({ rank: 'specialist', manager: 2, why: 'Знает дело.', company: [{ worker: 1, rank: 'director', manager: null }, { worker: 2, rank: 'manager', manager: 1 }, { worker: 3, rank: 'specialist', manager: 2 }] }))
      .toMatchObject({ rank: 'specialist', managerId: 'b', why: 'Знает дело.', company: [place('new', 'b'), place('a', null, 'director'), place('b', 'a', 'manager'), place('c', 'b')] });
  });
  it('a new leader gets those whom it should oversee', () => {
    expect(read({ rank: 'director', manager: null, company: [{ worker: 1, rank: 'manager', manager: 0 }, { worker: 3, manager: 0 }] }).company)
      .toEqual([place('new', null, 'director'), place('a', 'new', 'manager'), place('b', 'a'), place('c', 'new')]);
  });
  it.each([
    ['nothing is said', { rank: 'king' }, [place('new'), ...staff]],
    ['the people are unknown', { manager: 9, company: [{ worker: 9, manager: 1 }, { worker: 3, manager: 'Вера' }, null] }, [place('new'), ...staff]],
    ['the others make a circle', { manager: 2, company: [{ worker: 1, manager: 3 }, { worker: 3, manager: 1 }] }, [place('new', 'b'), ...staff]],
    ['the new one is above itself', { manager: 0 }, [place('new'), ...staff]],
    ['the new one and its overseer are above each other', { manager: 1, company: [{ worker: 1, manager: 0 }] }, [place('new', 'a'), ...staff]],
  ])('stays as it is when %s', (_, changes, company) => { expect(read(changes).company).toEqual(company); });
});

describe('the places in the company', () => {
  const placeOf = (id: string) => { const { rank, managerId } = office.view().workers.find((worker) => worker.id === id) ?? {}; return [rank, managerId]; };
  const change = (id: string, changes: Partial<WorkerDraft>) => office.saveWorker(draft({ id, ...changes }));

  it('are saved for the new worker and the others together, and kept after a restart', async () => {
    const [a, b] = [hire(), hire()];
    const lead = ok(office.saveWorker(draft({ rank: 'director', managerId: null, others: [place(a, newcomer, 'manager'), place(b, a)] })));
    await office.close();
    open();
    expect([a, b, lead].map(placeOf)).toEqual([['manager', lead], ['specialist', a], ['director', null]]);
    // An ordinary change keeps the place.
    ok(change(a, { name: 'Аня' }));
    expect(placeOf(a)).toEqual(['manager', lead]);
  });
  it('are refused when somebody would be above themselves or under a stranger, and nothing is changed', () => {
    const a = hire();
    const b = hire({ managerId: a });
    for (const refused of [change(a, { managerId: b }), change(a, { managerId: a }), change(a, { managerId: 'нет' }), office.saveWorker(draft({ managerId: b, others: [place(a, newcomer)] }))]) {
      expect(refused).toEqual({ ok: false, problem: 'worker-manager' });
    }
    expect([a, b].map(placeOf)).toEqual([['specialist', null], ['specialist', a]]);
    expect(office.view().workers).toHaveLength(2);
  });
  it('go up when an overseer is fired, and an old proposal does not bring the fired one back', () => {
    const top = hire({ rank: 'director' });
    const middle = hire({ rank: 'manager', managerId: top });
    const low = hire({ managerId: middle });
    ok(office.fireWorker(middle));
    expect(placeOf(low)).toEqual(['specialist', top]);
    ok(office.saveWorker(draft({ managerId: top, others: [place(low, middle)] })));
    expect(placeOf(low)).toEqual(['specialist', top]);
    expect(office.saveWorker(draft({ managerId: middle }))).toEqual({ ok: false, problem: 'worker-manager' });
    ok(office.fireWorker(top));
    ok(office.returnWorker(middle));
    expect([placeOf(low), placeOf(middle)]).toEqual([['specialist', null], ['manager', null]]);
  });
  it('the head of the company is the one above the most people', () => {
    expect(headOf([place('a'), place('b')])).toBeNull();
    expect(headOf([place('c', 'b'), place('b', 'a'), place('d', 'b'), place('a')])).toBe('a');
  });
});

describe('asking the HR agent', () => {
  let service: FakeModel;
  const ask = (changes: object = {}) => office.askHr({ position: ' юрист ', connectionId: 'c', modelId: 'paid', ...changes });
  beforeEach(async () => {
    service = new FakeModel('openai');
    await service.start();
    serveAt(service.baseUrl);
    saveConnections('paid', 'local');
    await office.close();
    open(3, { dayMoney: 0.01, taskTokens: null });
  });
  afterEach(() => service.stop());

  it('makes one request without the engine, and hires nobody', async () => {
    service.play({ text: JSON.stringify(good) });
    expect(await ask()).toEqual({ ok: true, proposal: good });
    expect(service.requests).toHaveLength(1);
    expect(service.requests[0]?.body).toMatchObject({ model: 'paid', stream: true, max_tokens: 8_000, messages: [{ role: 'system' }, { role: 'user', content: 'Position: юрист\n\nPresent workers:\n(nobody)' }] });
    expect(engines).toHaveLength(0);
    expect(office.view().workers).toEqual([]);
  });

  it('studies everybody who works now, every time', async () => {
    const lead = hire({ name: 'Глеб', role: 'custom', position: 'Тимлид', modelId: 'paid', rank: 'manager' });
    hire({ name: 'Вера', modelId: 'paid', managerId: lead, instruction: 'Пишешь\nкод.' });
    ok(office.fireWorker(hire({ name: 'Сеня', modelId: 'paid' })));
    service.play({ text: JSON.stringify({ ...good, manager: 1, why: 'Он ведёт команду.' }) });
    expect(await ask()).toMatchObject({ ok: true, proposal: { managerId: lead, why: 'Он ведёт команду.' } });
    const messages = service.requests[0]?.body['messages'] as { content: string }[];
    expect(messages[1]?.content).toBe('Position: юрист\n\nPresent workers:\n1. Глеб, Тимлид, manager, overseen by nobody. Ты программист.\n2. Вера, Программист, specialist, overseen by 1. Пишешь код.');
  });

  it('counts the money towards the day, also after a restart, and stops at the limit', async () => {
    service.usage = { input: 1_000, output: 1_000, cacheRead: 0, cacheWrite: 0 };
    service.play({ text: JSON.stringify(good) });
    await ask();
    const spent = [expect.objectContaining({ day: dayOf(new Date()), cost: 0.012, input: 1_000, output: 1_000 })];
    expect(office.view().hiring).toEqual(spent);
    expect(await ask()).toEqual({ ok: false, problem: 'day-limit' });
    expect(service.requests).toHaveLength(1);
    // A model on this computer costs nothing and may go on.
    service.play({ text: JSON.stringify(good) });
    expect(await ask({ modelId: 'local' })).toMatchObject({ ok: true });
    await office.close();
    open();
    expect(office.view().hiring).toMatchObject([{ cost: 0.012, input: 2_000 }]);
  });

  it('explains what went wrong', async () => {
    expect(await ask({ position: ' ' })).toEqual({ ok: false, problem: 'position' });
    expect(await ask({ modelId: 'gone' })).toEqual({ ok: false, problem: 'worker-model' });
    service.play({ status: 402, message: 'x' }, { status: 429, message: 'x' }, { text: 'Привет!' });
    expect(await ask()).toEqual({ ok: false, problem: 'no-money' });
    expect(await ask()).toEqual({ ok: false, problem: 'busy' });
    expect(await ask()).toEqual({ ok: false, problem: 'no-answer' });
    await service.stop();
    expect(await ask({ modelId: 'local' })).toEqual({ ok: false, problem: 'no-internet' });
    await service.start();
  });

  it('can be cancelled, and the part that was written is still counted', async () => {
    service.play({ text: 'я'.repeat(2_000), delay: 20 });
    const asked = ask();
    await vi.waitFor(() => { expect(service.requests).toHaveLength(1); });
    await new Promise((done) => { setTimeout(done, 150); });
    office.cancelAsking();
    expect(await asked).toEqual({ ok: false, problem: null });
    await vi.waitFor(() => { expect(service.closedEarly).toBe(1); });
    expect(office.view().hiring).toMatchObject([{ estimated: true }]);
  });

  it('a new request replaces the old one, and closing the program ends it', async () => {
    service.play({ hang: true }, { hang: true });
    const first = ask();
    await vi.waitFor(() => { expect(service.requests).toHaveLength(1); });
    const second = ask();
    expect(await first).toEqual({ ok: false, problem: null });
    await vi.waitFor(() => { expect(service.requests).toHaveLength(2); });
    await office.close();
    expect(await second).toEqual({ ok: false, problem: null });
    expect(await ask()).toEqual({ ok: false, problem: null });
  });

  it('the position is kept only for an own role', () => {
    ok(office.saveWorker(draft({ role: 'custom', position: ' Юрист ', modelId: 'paid' })));
    ok(office.saveWorker(draft({ role: 'writer', position: 'Юрист', modelId: 'paid' })));
    expect(office.view().workers.map(({ position }) => position)).toEqual(['Юрист', undefined]);
  });
});
