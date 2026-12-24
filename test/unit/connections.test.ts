import { existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanAddress } from '../../src/core/connections/address';
import { anthropicPrice } from '../../src/core/connections/anthropic-prices';
import { Connections, type KeyVault } from '../../src/core/connections/connections';
import { testServices } from '../../src/core/connections/test-services';
import { isPageName, type NewConnection, type Service } from '../../src/shared/connections';
import { FakeServices, goodKey } from '../fake-models/fake-services';

const reversed = (text: string): string => Buffer.from(text).reverse().toString();
const vault: KeyVault = {
  available: () => Promise.resolve(true),
  encrypt: (key) => Promise.resolve(`encrypted:${reversed(key)}`),
  decrypt: (text) => Promise.resolve(reversed(text.slice(10))),
};
const request = (service: Service, extra: Partial<NewConnection> = {}): NewConnection => ({ service, key: goodKey, name: '', address: '', model: '', ...extra });

let folder: string;
let file: string;
let fake: FakeServices;
const open = (own: Partial<KeyVault> = {}): Connections => new Connections({ file, vault: { ...vault, ...own }, addresses: fake.addresses });
beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), 'подключения тест '));
  file = join(folder, 'connections.json');
  fake = new FakeServices();
  await fake.start();
});
afterEach(async () => {
  vi.restoreAllMocks();
  await fake.stop();
  await rm(folder, { recursive: true, force: true });
});

describe('Anthropic', () => {
  it('gets models with prices and three suggestions', async () => {
    const result = await open().add(request('anthropic'));
    expect(result.ok).toBe(true);
    const [connection] = result.connections;
    expect(connection).toMatchObject({ service: 'anthropic', hasKey: true, address: null, problem: null });
    expect(connection?.suggested).toEqual({ economy: 'claude-haiku-5-5', regular: 'claude-sonnet-5-6', strong: 'claude-opus-9' });
    const price = (id: string): unknown => connection?.models.find((model) => model.id === id)?.price;
    expect(price('claude-sonnet-5-6')).toEqual({ input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 });
    expect(price('claude-haiku-4-5-20251001')).toEqual({ input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25 });
    // A model newer than the table must not look free.
    expect(price('claude-opus-9')).toBeNull();
    const trial = fake.calls.find((call) => call.path.endsWith('/messages'));
    expect(trial?.body).toMatchObject({ model: 'claude-haiku-5-5', max_tokens: 1 });
  });

  it.each([
    ['a payment problem', 402, { error: { type: 'billing_error', message: 'x' } }],
    ['an empty balance', 400, { error: { type: 'invalid_request_error', message: 'Your credit balance is too low to access the API.' } }],
    ['a reached spend cap', 429, { error: { type: 'rate_limit_error', message: 'x', details: { error_code: 'enforced_spend_limit_reached' } } }],
  ])('keeps a right key and reports %s', async (_name, status, body) => {
    fake.answers.set('/messages', [status, body]);
    const result = await open().add(request('anthropic'));
    expect(result).toMatchObject({ ok: true, connections: [{ problem: 'no-money' }] });
  });

  it.each([[529, {}], [429, { error: { type: 'rate_limit_error' } }], [404, {}]])('does not worry when the trial word fails with %s', async (status, body) => {
    fake.answers.set('/messages', [status, body]);
    expect(await open().add(request('anthropic'))).toMatchObject({ ok: true, connections: [{ problem: null }] });
  });

  it('knows the higher price of long prompts', () => {
    expect(anthropicPrice('claude-haiku-5-5')?.long).toEqual({ above: 100_000, input: 0.5, output: 2.5, cacheRead: 0.05, cacheWrite: 0.625 });
    expect(anthropicPrice('toString')).toBeNull();
  });
});

describe('OpenRouter', () => {
  it('shows only models that can work, with prices from the service', async () => {
    const { connections: [connection] } = await open().add(request('openrouter'));
    expect(connection?.models.map(({ id }) => id)).toEqual([
      'anthropic/claude-sonnet-5.5', 'anthropic/claude-sonnet-5.6', 'anthropic/claude-haiku-5.5', 'some/free:free', 'some/depends', 'some/by-hour', 'some/long',
    ]);
    const price = (id: string): unknown => connection?.models.find((model) => model.id === id)?.price;
    expect(price('anthropic/claude-sonnet-5.6')).toEqual({ input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 });
    expect(price('some/free:free')).toEqual({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
    expect(price('some/depends')).toBeNull();
    expect(price('some/by-hour')).toEqual({ input: 0.3, output: 1.2, cacheRead: 0.006, cacheWrite: 0.3 });
    expect(price('some/long')).toEqual({ input: 8, output: 40, cacheRead: 8, cacheWrite: 8, long: { above: 272_000, input: 16, output: 60, cacheRead: 16, cacheWrite: 16 } });
    expect(connection?.suggested).toEqual({ economy: 'anthropic/claude-haiku-5.5', regular: 'anthropic/claude-sonnet-5.6' });
  });

  it('refuses a wrong key although the list of models is public', async () => {
    expect(await open().add(request('openrouter', { key: 'sk-wrong' }))).toEqual({ ok: false, problem: 'key-refused', connections: [] });
  });

  it.each([
    ['/credits', { data: { total_credits: 5, total_usage: 5 } }],
    ['/key', { data: { limit: 5, limit_remaining: 0 } }],
  ])('notices missing money from %s', async (path, body) => {
    fake.answers.set(path, [200, body]);
    expect(await open().add(request('openrouter'))).toMatchObject({ ok: true, connections: [{ problem: 'no-money' }] });
  });

  it('works when the key may not see the balance', async () => {
    fake.answers.set('/credits', [403, {}]);
    expect(await open().add(request('openrouter'))).toMatchObject({ ok: true, connections: [{ problem: null }] });
  });
});

describe('Ollama', () => {
  it('finds models that can use tools, without a key', async () => {
    const { connections: [connection] } = await open().add(request('ollama', { key: '' }));
    expect(connection).toMatchObject({ hasKey: false, problem: null, smallContext: null });
    expect(connection?.models).toEqual([
      { id: 'qwen4:8b', name: 'qwen4:8b', contextTokens: 131_072, outputTokens: null, price: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } },
      { id: 'big:cloud', name: 'big:cloud', contextTokens: 131_072, outputTokens: null, price: null },
    ]);
  });

  it('warns about a small context when a loaded model shows it', async () => {
    fake.answers.set('/api/ps', [200, { models: [{ model: 'qwen4:8b', context_length: 4096 }] }]);
    expect((await open().add(request('ollama'))).connections[0]?.smallContext).toBe(4096);
    fake.answers.set('/api/ps', [200, { models: [{ model: 'qwen4:8b', context_length: 64_000 }] }]);
    expect((await open().add(request('ollama'))).connections[0]?.smallContext).toBeNull();
  });

  it('tells apart a missing program and missing models', async () => {
    fake.answers.set('/api/tags', [200, { models: [{ model: 'old-talker' }] }]);
    expect(await open().add(request('ollama'))).toMatchObject({ ok: false, problem: 'ollama-empty' });
    fake.answers.set('/api/tags', [200, '<html>something else</html>']);
    expect(await open().add(request('ollama'))).toMatchObject({ ok: false, problem: 'ollama-off' });
    const connections = open();
    await fake.stop();
    expect(await connections.add(request('ollama'))).toMatchObject({ ok: false, problem: 'ollama-off' });
  });
});

describe('another service', () => {
  const other = (extra: Partial<NewConnection> = {}): NewConnection => request('other', { address: `${fake.root}/other/v1/`, name: ' Маяк ', ...extra });

  it('takes the list of models and never invents a price', async () => {
    const result = await open().add(other());
    expect(result.connections).toMatchObject([{ name: 'Маяк', address: `${fake.root}/other/v1`, problem: null, models: [{ id: 'text-embedding', price: null }, { id: 'mayak-1', price: null }] }]);
    expect(fake.calls.at(-1)?.body).toMatchObject({ model: 'mayak-1', max_tokens: 1 });
  });

  it('proves the key with a word when the list is public', async () => {
    fake.answers.set('/models', [200, { data: [{ id: 'mayak-1' }] }]);
    expect(await open().add(other({ key: 'wrong' }))).toMatchObject({ ok: false, problem: 'key-refused' });
    fake.answers.set('/chat/completions', [429, { error: { code: 'insufficient_quota' } }]);
    expect(await open().add(other())).toMatchObject({ ok: true, connections: [{ problem: 'no-money' }] });
  });

  it('asks for the name of a model when there is no list, and remembers it', async () => {
    fake.answers.set('/models', [404, {}]);
    const connections = open();
    expect(await connections.add(other())).toMatchObject({ ok: false, problem: 'model-needed' });
    const result = await connections.add(other({ model: 'mayak-2' }));
    expect(result).toMatchObject({ ok: true, connections: [{ models: [{ id: 'mayak-2' }] }] });
    expect(await connections.check(result.connections[0]?.id ?? '')).toMatchObject({ ok: true });
    fake.answers.set('/chat/completions', [404, { error: { message: 'The model does not exist' } }]);
    expect((await connections.add(other({ model: 'mistake' }))).ok).toBe(false);
  });

  it('adds the version when the address was copied without it', async () => {
    fake.answers.set('/v1/models', [200, { data: [{ id: 'm' }] }]);
    expect((await open().add(other({ address: fake.root }))).connections[0]?.address).toBe(`${fake.root}/v1`);
  });

  it.each([
    ['https://api.example.com/v1/chat/completions', 'https://api.example.com/v1'], [' api.example.com/v1/ ', 'https://api.example.com/v1'],
    ['localhost:1234/v1', 'http://localhost:1234/v1'], ['https://api.example.com/', 'https://api.example.com'], ['HTTPS://API.Example.com/V1/models', 'https://api.example.com/V1'],
  ])('understands the address "%s"', (typed, clean) => { expect(cleanAddress(typed)).toBe(clean); });

  it.each([
    ['', 'address-format'], ['маяк', 'address-format'], ['ftp://a.b/', 'address-format'], ['https://user:pass@a.b/', 'address-format'], ['https://a.b/?key=1', 'address-format'],
    ['http://api.example.com/v1', 'address-insecure'], ['http://localhost.evil.com/', 'address-insecure'],
  ])('refuses the address "%s"', (typed, problem) => { expect(() => cleanAddress(typed)).toThrow(problem); });
});

describe('problems', () => {
  it.each([[401, 'key-refused'], [403, 'key-forbidden'], [402, 'no-money'], [429, 'busy'], [500, 'service-down'], [529, 'service-down'], [302, 'address-wrong'], [418, 'unexpected']])(
    'an answer %s means %s', async (status, problem) => {
      fake.answers.set('/models', [status, {}]);
      expect(await open().add(request('anthropic'))).toEqual({ ok: false, problem, connections: [] });
      expect(existsSync(file)).toBe(false);
    });

  it.each([['ENOTFOUND', 'no-internet'], ['ENETUNREACH', 'no-internet'], ['ECONNREFUSED', 'service-down'], ['CERT_HAS_EXPIRED', 'certificate'], ['DEPTH_ZERO_SELF_SIGNED_CERT', 'certificate']])(
    'a network error %s means %s', async (code, problem) => {
      vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed', { cause: Object.assign(new Error('x'), { code }) }));
      expect(await open().add(request('anthropic'))).toMatchObject({ ok: false, problem });
    });

  it('checks the key itself before any request', async () => {
    expect(await open().add(request('anthropic', { key: '  ' }))).toMatchObject({ problem: 'key-empty' });
    for (const key of ['мой ключ', 'sk one two', 'sk\nx']) expect(await open().add(request('anthropic', { key }))).toMatchObject({ problem: 'key-format' });
    expect(fake.calls).toEqual([]);
  });

  it('saves and sends nothing when encryption is not available', async () => {
    expect(await open({ available: () => Promise.resolve(false) }).add(request('anthropic'))).toMatchObject({ ok: false, problem: 'no-encryption' });
    expect(fake.calls).toEqual([]);
    expect(await open({ encrypt: () => Promise.reject(new Error(goodKey)) }).add(request('anthropic'))).toMatchObject({ ok: false, problem: 'no-encryption' });
    expect(existsSync(file)).toBe(false);
  });

  it('reports a file that cannot be written and does not pretend', async () => {
    writeFileSync(join(folder, 'not-a-folder'), '');
    const connections = new Connections({ file: join(folder, 'not-a-folder', 'c.json'), vault, addresses: fake.addresses });
    await expect(connections.add(request('anthropic'))).resolves.toEqual({ ok: false, problem: 'not-saved', connections: [] });
  });
});

describe('saved connections', () => {
  it('survive a restart; the key is only in its encrypted form', async () => {
    const result = await open().add(request('anthropic'));
    expect(JSON.stringify(result)).not.toContain(goodKey);
    expect(JSON.stringify(result)).not.toContain('encrypted:');
    for (const name of readdirSync(folder)) expect(readFileSync(join(folder, name), 'utf8')).not.toContain(goodKey);
    const again = open();
    expect(again.list()).toEqual(result.connections);
    expect(await again.readKey(result.connections[0]?.id ?? '')).toBe(goodKey);
  });

  it('adding the same service again replaces its key', async () => {
    const connections = open();
    const first = await connections.add(request('anthropic'));
    fake.key = 'sk-second';
    const second = await connections.add(request('anthropic', { key: 'sk-second' }));
    expect(second.connections.map(({ id }) => id)).toEqual(first.connections.map(({ id }) => id));
    expect(await connections.readKey(second.connections[0]?.id ?? '')).toBe('sk-second');
  });

  it('a refused new key leaves the old one', async () => {
    const connections = open();
    const id = (await connections.add(request('anthropic'))).connections[0]?.id ?? '';
    expect(await connections.replaceKey(id, 'sk-wrong')).toMatchObject({ ok: false, problem: 'key-refused', connections: [{ problem: null }] });
    expect(await connections.readKey(id)).toBe(goodKey);
  });

  it('a later check shows a problem, keeps the models and recovers', async () => {
    const connections = open();
    const id = (await connections.add(request('anthropic'))).connections[0]?.id ?? '';
    fake.key = 'changed-in-the-cabinet';
    expect(await connections.check(id)).toMatchObject({ ok: false, problem: 'key-refused', connections: [{ problem: 'key-refused' }] });
    expect(open().list()[0]).toMatchObject({ problem: 'key-refused' });
    expect(open().list()[0]?.models.length).toBe(5);
    fake.key = goodKey;
    expect(await connections.check(id)).toMatchObject({ ok: true, connections: [{ problem: null }] });
  });

  it('explains a key that Windows can no longer decrypt', async () => {
    const id = (await open().add(request('anthropic'))).connections[0]?.id ?? '';
    expect(await open({ decrypt: () => Promise.reject(new Error('x')) }).check(id)).toMatchObject({ ok: false, problem: 'key-unreadable' });
  });

  it('removes a connection with its key', async () => {
    const connections = open();
    const id = (await connections.add(request('anthropic'))).connections[0]?.id ?? '';
    expect(connections.remove(id)).toEqual({ ok: true, id, connections: [] });
    expect(readFileSync(file, 'utf8')).not.toContain('encrypted:');
  });

  it.each(['{broken', '{}', '{"connections":[{"id":1}]}'])('starts empty with a damaged file but keeps a copy: %s', (content) => {
    writeFileSync(file, content);
    expect(open().list()).toEqual([]);
    expect(readFileSync(`${file}.damaged`, 'utf8')).toBe(content);
  });

  it('tells the engine sizes, not keys', async () => {
    const connections = open();
    await connections.add(request('ollama'));
    await connections.add(request('anthropic'));
    const engine = connections.forEngine((id) => `http://proxy/${id}`);
    expect(engine[0]).toMatchObject({ format: 'openai', models: [{ id: 'qwen4:8b', contextTokens: 64_000, outputTokens: 8_000 }, {}] });
    expect(engine[1]).toMatchObject({ format: 'anthropic', models: [{ contextTokens: 1_000_000, outputTokens: 128_000 }, {}, {}, {}, {}] });
    expect(JSON.stringify([engine, connections.forProxy()])).not.toContain(goodKey);
  });
});

it('fake services are only for tests, and pages only from the list', () => {
  const value = JSON.stringify({ anthropic: 'http://127.0.0.1:5/v1', openrouter: 'https://evil.example/' });
  expect(testServices(false, value)).toEqual({ anthropic: 'http://127.0.0.1:5/v1' });
  expect(testServices(true, value)).toEqual({});
  for (const page of ['https://evil.example', 'toString', '', null, 5]) expect(isPageName(page)).toBe(false);
});
