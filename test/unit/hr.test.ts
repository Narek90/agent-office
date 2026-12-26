import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readProposal } from '../../src/core/hr';
import { dayOf } from '../../src/shared/spending';
import { FakeModel } from '../fake-models/fake-model';
import { draft, engines, office, ok, open, saveConnections, serveAt } from './office-setup';

const good = {
  position: 'Юрист', summary: 'Читает договоры.', limits: '', compared: [{ name: 'Судебный юрист', text: 'Ищет слабые места.' }],
  stack: [{ name: 'Чек-лист', text: 'Ничего не забыть.' }], instruction: 'Ты юрист.', mode: 'look', level: 'strong',
};

describe('the proposal of the HR agent', () => {
  it('is found between other words and in a block of code', () => {
    expect(readProposal(`Вот:\n\`\`\`json\n${JSON.stringify(good)}\n\`\`\``, 'x')).toEqual(good);
  });

  it('never gives full freedom, and repairs what is wrong or missing', () => {
    expect(readProposal(JSON.stringify({ ...good, mode: 'all', level: 'best', position: 5, stack: 'много', compared: [null, { name: '' }, { name: 'А' }] }), 'юрист'))
      .toEqual({ ...good, mode: 'ask', level: 'regular', position: 'юрист', stack: [], compared: [{ name: 'А', text: '' }] });
    const long = readProposal(JSON.stringify({ ...good, instruction: 'я'.repeat(50_000), stack: Array.from({ length: 99 }, () => good.stack[0]) }), 'x');
    expect([long.instruction.length, long.stack.length]).toEqual([8_000, 10]);
  });

  it.each(['', 'Не знаю такой профессии.', '{"position": "Юрист", "instr', '[]', '{"instruction": " "}'])('is refused without an instruction: %s', (answer) => {
    expect(() => readProposal(answer, 'x')).toThrow('no-answer');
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
    expect(service.requests[0]?.body).toMatchObject({ model: 'paid', stream: true, max_tokens: 8_000, messages: [{ role: 'system' }, { role: 'user', content: 'Position: юрист' }] });
    expect(engines).toHaveLength(0);
    expect(office.view().workers).toEqual([]);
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
