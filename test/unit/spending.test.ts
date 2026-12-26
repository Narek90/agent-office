import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { anthropicPrice } from '../../src/core/connections/anthropic-prices';
import { costOf, isFree } from '../../src/core/spending/cost';
import { Store } from '../../src/core/store';
import { modelReason } from '../../src/core/tasks/reasons';
import { UsageMeter, type MeasuredUsage } from '../../src/proxy/usage-meter';
import { readDollars, readWhole, spentWords } from '../../src/shared/money';
import { clean, dayOf, limitState, nothing, sum } from '../../src/shared/spending';
import { texts } from '../../src/shared/texts';
import { connections, data, engine, folder, give, hire, money, news, office, ok, open, quiet, saveConnections, session, state, store, task } from './office-setup';

afterEach(() => { vi.useRealTimers(); });
const tokens = (input: number, output = 0, cacheRead = 0, cacheWrite = 0) => ({ input, output, cacheRead, cacheWrite });

describe('the price of a request', () => {
  // Worked out by hand from the page of prices.
  it.each([
    ['claude-sonnet-5-6', tokens(123_456, 7_890, 1_000_000, 200_000), 0.246912 + 0.0789 + 0.1 + 0.5],
    ['claude-opus-5-6', tokens(10_000, 5_000, 500_000, 40_000), 0.04 + 0.1 + 0.1 + 0.2],
    ['claude-haiku-4-5-20251001', tokens(1_000_000, 100_000, 100_000, 100_000), 1 + 0.5 + 0.01 + 0.125],
    // The longer price begins after 100 thousand, counts the cache too, and is for the whole request.
    ['claude-haiku-5-5', tokens(50_000, 10_000, 30_000, 20_000), 0.005 + 0.005 + 0.0003 + 0.0025],
    ['claude-haiku-5-5', tokens(50_001, 10_000, 30_000, 20_000), 0.0250005 + 0.025 + 0.0015 + 0.0125],
  ])('%s', (model, used, expected) => { expect(costOf(used, anthropicPrice(model))).toBeCloseTo(expected, 9); });

  it('an unknown price is neither zero nor free', () => {
    expect(costOf(tokens(1), null)).toBeNull();
    expect(isFree(null)).toBe(false);
    const zero = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
    expect([isFree(zero), isFree({ ...zero, output: 1 }), isFree({ ...zero, long: { ...zero, above: 5, input: 1 } })]).toEqual([true, false, false]);
  });

  it('thousands of small sums do not drift', () => {
    expect(sum(Array.from({ length: 10_000 }, () => ({ ...nothing, cost: 0.0001 }))).cost).toBe(1);
    expect(clean(0.1 + 0.2)).toBe(0.3);
  });
});

function measure(format: 'anthropic' | 'openai', events: unknown[], requestBytes = 400): Promise<MeasuredUsage | null> {
  return new Promise((resolve) => {
    let found: MeasuredUsage | null = null;
    const meter = new UsageMeter(format, requestBytes, (usage) => { found = usage; });
    meter.on('close', () => { resolve(found); }).resume();
    const stream = Buffer.from(events.map((event) => `data: ${typeof event === 'string' ? event : JSON.stringify(event)}\n\n`).join(''));
    // The borders of the pieces are anywhere, also inside a letter.
    for (let at = 0; at < stream.length; at += 7) meter.write(stream.subarray(at, at + 7));
    meter.end();
  });
}

describe('reading the usage from an answer', () => {
  it('Anthropic: the last count is for the whole message', async () => {
    expect(await measure('anthropic', [
      { type: 'message_start', message: { usage: { input_tokens: 10, cache_read_input_tokens: 20, cache_creation_input_tokens: 30, output_tokens: 1 } } },
      { type: 'content_block_delta', delta: { text: 'Привет' } },
      { type: 'message_delta', usage: { output_tokens: 5 } }, { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { input_tokens: 12, output_tokens: 9 } },
    ])).toEqual({ tokens: tokens(12, 9, 20, 30), charged: null, estimated: false });
  });

  const end = { choices: [{ delta: { content: 'x' }, finish_reason: 'stop' }] };
  it('OpenAI: the cache is a part of the prompt', async () => {
    expect(await measure('openai', [end, { choices: [], usage: { prompt_tokens: 100, completion_tokens: 7, prompt_tokens_details: { cached_tokens: 60, cache_write_tokens: 10 } } }, '[DONE]']))
      .toEqual({ tokens: tokens(30, 7, 60, 10), charged: null, estimated: false });
  });

  it('OpenRouter: takes the sum that was really charged', async () => {
    const usage = { prompt_tokens: 100, completion_tokens: 7, cost: 0.01, cost_details: { upstream_inference_cost: 0.2 } };
    expect((await measure('openai', [end, { usage }]))?.charged).toBe(0.01);
    expect((await measure('openai', [end, { usage: { ...usage, is_byok: true } }]))?.charged).toBeCloseTo(0.21);
  });

  it('a service that does not count: guesses and says so', async () => {
    expect(await measure('openai', [{ choices: [{ delta: { content: 'я'.repeat(200), tool_calls: [{ function: { arguments: 'x'.repeat(40) } }] } }] }, end, '[DONE]']))
      .toEqual({ tokens: tokens(100, 111), charged: null, estimated: true });
  });

  it('an error or something strange costs nothing', async () => {
    expect(await measure('anthropic', [{ type: 'error', error: { message: 'overloaded' } }, 'не JSON', 5, null])).toBeNull();
    expect(await measure('openai', [{ error: { message: 'x' } }])).toBeNull();
  });
});

describe('words about money', () => {
  const say = (changes: object, language: 'ru' | 'en' = 'en') => spentWords({ ...nothing, input: 5, ...changes }, texts[language], language);
  it('never looks like zero when it is not', () => {
    expect([say({}), say({ cost: 0.004 }), say({ cost: 1.255 }), say({ unpriced: true }), say({ unpriced: true, cost: 2 }), say({ estimated: true, cost: 2 })])
      .toEqual(['$0.00', 'less than $0.01', '$1.26', 'price unknown', '$2.00 and an unknown price', 'about $2.00']);
    expect(say({ cost: 1.5 }, 'ru').replace(/\s/g, ' ')).toBe('1,50 $');
  });

  it('reads what people type', () => {
    expect(['3', '3,5', ' $3.50 ', '3,50 $', '1,000', '-3', 'три', '3.555', ''].map(readDollars)).toEqual([3, 3.5, 3.5, 3.5, null, null, null, null, null]);
    expect(['200000', '200 000', '200\u00a0000', '1,000,000', '1.5', '20 00', 'x', ''].map(readWhole)).toEqual([200_000, 200_000, 200_000, 1_000_000, null, null, null, null]);
  });

  it('the warning begins at exactly 80%', () => {
    expect([2.39, 2.4, 2.99, 3, 4].map((used) => limitState(used, 3))).toEqual(['fine', 'near', 'near', 'reached', 'reached']);
    expect(limitState(1e9, null)).toBe('fine');
  });

  it('knows the message of Anthropic about its own limit', () => {
    expect(modelReason({ statusCode: 400, message: 'You have reached your specified API usage limits. You will regain access on 2027-01-01.' })).toBe('no-money');
  });
});

/** The engine without a process does not go through the proxy, so the test asks for it. */
const request = (sessionId: string | null, connectionId = 'c') =>
  (office as unknown as { admit: (request: object) => { refuse: string } | { count: (usage: MeasuredUsage) => void } }).admit({ sessionId, connectionId });
const use = (sessionId: string, used: Partial<ReturnType<typeof tokens>>): void => {
  const answer = request(sessionId);
  if ('refuse' in answer) throw new Error(answer.refuse);
  answer.count({ tokens: { ...tokens(0), ...used }, charged: null, estimated: false });
};
const reopen = async (dayMoney: number | null, taskTokens: number | null): Promise<void> => {
  await office.close();
  saveConnections('m', 'paid', 'local');
  open(3, { dayMoney, taskTokens });
};
const million = 1_000_000;

describe('limits', () => {
  it('warns once at 80%, stops at the limit before the next request, and goes on after it is raised', async () => {
    await reopen(10, null);
    const a = folder('a');
    const [first, second, free] = [give(hire({ modelId: 'paid' }), a, 'раз'), give(hire({ modelId: 'paid' }), a, 'два'), give(hire({ modelId: 'local' }), folder('b'), 'три')];
    await state(first, 'working');
    await state(free, 'working');
    use(session('раз'), { input: 3.9 * million });
    expect(money).toEqual([]);
    use(session('раз'), { input: 0.1 * million });
    use(session('раз'), { output: 1_000 });
    expect(money).toEqual([['near', 8, 10]]);
    use(session('раз'), { output: 200_000 });
    expect(money).toEqual([['near', 8, 10], ['reached', 10.01, 10]]);
    // The one in the queue does not begin, and the finished answer is not lost.
    expect(task(second)).toMatchObject({ state: 'stopped', reason: 'day-limit' });
    expect(task(first).state).toBe('working');
    expect(request(session('раз'))).toHaveProperty('refuse');
    expect(task(first)).toMatchObject({ state: 'stopped', reason: 'day-limit' });
    await vi.waitFor(() => { expect(engine().aborted).toEqual([session('раз')]); });
    // A model on this computer costs nothing and works on.
    use(session('три'), { input: 50 * million });
    expect(task(free).state).toBe('working');
    expect(office.continueTask(first, '')).toEqual({ ok: false, problem: 'day-limit' });
    expect(office.giveTask({ workerId: task(first).workerId, projectIds: [task(first).projectId], text: 'x' })).toEqual({ ok: false, problem: 'day-limit' });
    office.setSpendingLimits({ dayMoney: 20, taskTokens: null });
    ok(office.continueTask(first, ''));
    await state(first, 'working');
    expect(news.filter(([kind]) => kind === 'error' || kind === 'limit')).toEqual([]);
  });

  it('a task that finishes with its last allowed answer is done', async () => {
    await reopen(1, null);
    const id = give(hire({ modelId: 'paid' }), folder('a'), 'раз');
    await state(id, 'working');
    use(session('раз'), { input: million });
    engine().finish(session('раз'));
    expect(task(id).state).toBe('done');
  });

  it('the next day begins from zero, and nothing starts by itself', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 26, 23, 50) });
    await reopen(1, null);
    const id = give(hire({ modelId: 'paid' }), folder('a'), 'раз');
    await state(id, 'working');
    use(session('раз'), { input: million });
    expect(request(session('раз'))).toHaveProperty('refuse');
    vi.setSystemTime(new Date(2026, 11, 27, 0, 1));
    office.refresh();
    expect(task(id)).toMatchObject({ state: 'stopped', reason: 'day-limit' });
    await vi.waitFor(() => { ok(office.continueTask(id, '')); });
    await state(id, 'working');
    use(session('раз'), { output: 1_000 });
    expect(task(id).spent.map(({ day, cost }) => [day, cost])).toEqual([['2026-12-26', 2], ['2026-12-27', 0.01]]);
  });

  it('the limit of one task counts every token and begins again when the person agrees', async () => {
    await reopen(null, 1_000);
    const id = give(hire(), folder('a'), 'раз');
    await state(id, 'working');
    use(session('раз'), { input: 100, output: 200, cacheRead: 300, cacheWrite: 399 });
    use(session('раз'), { input: 1 });
    expect(request(session('раз'))).toHaveProperty('refuse');
    expect(task(id)).toMatchObject({ state: 'stopped', reason: 'task-limit', portion: 1_000 });
    expect(news).toEqual([['limit', 'Вера', 'раз']]);
    ok(office.continueTask(id, 'ещё'));
    await state(id, 'working');
    expect(task(id).portion).toBe(0);
    use(session('раз'), { input: 5 });
    expect(task(id).portion).toBe(5);
  });

  it('refuses requests without a working task, or for another service', async () => {
    const id = give(hire(), folder('a'), 'раз');
    await state(id, 'working');
    const known = session('раз');
    expect(request(known)).toHaveProperty('count');
    for (const answer of [request(null), request('чужой'), request(known, 'other')]) expect(answer).toHaveProperty('refuse');
    const late = request(known);
    ok(office.stopTask(id));
    expect(request(known)).toHaveProperty('refuse');
    // What was already written before the stop still costs money.
    if ('count' in late) late.count({ tokens: tokens(7), charged: null, estimated: true });
    expect(task(id).spent).toMatchObject([{ input: 7, unpriced: true, estimated: true }]);
  });

  it('remembers the spending after a restart, at the old price and without the connection', async () => {
    await reopen(10, null);
    const id = give(hire({ modelId: 'paid' }), folder('a'), 'раз');
    await state(id, 'working');
    use(session('раз'), { input: 4 * million, output: 1 });
    use(session('раз'), { cacheRead: 10 });
    const { spent } = task(id);
    expect(spent).toEqual([{ ...tokens(4 * million, 1, 10), day: dayOf(new Date()), cost: 8.000011, unpriced: false, estimated: false }]);
    await office.close();
    saveConnections('m');
    open(3, { dayMoney: 8, taskTokens: null });
    expect(connections.list()[0]?.models).toHaveLength(1);
    expect(task(id).spent).toEqual(spent);
    expect(office.continueTask(id, '')).toEqual({ ok: false, problem: 'day-limit' });
  });

  it('counts further when the disk is full', async () => {
    await reopen(1, null);
    const id = give(hire({ modelId: 'paid' }), folder('a'), 'раз');
    await state(id, 'working');
    const log = quiet();
    vi.spyOn(store, 'addUsage').mockImplementation(() => { throw new Error('disk full'); });
    use(session('раз'), { input: million });
    expect(log).toHaveBeenCalled();
    expect(request(session('раз'))).toHaveProperty('refuse');
    expect(task(id).reason).toBe('day-limit');
  });
});

it('the data of the previous version gets a place for the spending', async () => {
  const worker = hire();
  await office.close();
  const file = join(data, 'office.db');
  const old = new DatabaseSync(file);
  old.exec('DROP TABLE usage; DROP TABLE teams; PRAGMA user_version = 2;');
  old.close();
  open();
  expect(office.view().workers.map(({ id }) => id)).toEqual([worker]);
  expect(store.usage()).toEqual([]);
  const again = new Store(file);
  again.close();
});
