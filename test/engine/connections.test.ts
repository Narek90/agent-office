import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { Connections } from '../../src/core/connections/connections';
import type { ModelInfo, Service } from '../../src/shared/connections';
import type { EngineEvent } from '../../src/engines/engine';
import { OpenCodeEngine } from '../../src/engines/opencode';
import { ModelProxy } from '../../src/proxy/model-proxy';
import { FakeModel } from '../fake-models/fake-model';
import { filesContaining, program, realKey } from './office';

const secret = Buffer.from(`only for this test ${realKey}`).toString('hex');
const model = (id: string): ModelInfo => ({ id, name: id, contextTokens: 200_000, outputTokens: 64_000, price: null });

it.each([
  ['anthropic', 'claude-sonnet-5-6'],
  ['openrouter', 'anthropic/claude-sonnet-5.6'],
] as [Service, string][])('a saved %s connection works through the proxy and the engine', async (service, modelId) => {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'движок тест ')));
  const project = join(root, 'Мой проект');
  mkdirSync(project);
  const format = service === 'anthropic' ? 'anthropic' : 'openai';
  const fake = new FakeModel(format);
  await fake.start();
  const file = join(root, 'connections.json');
  // As many models as OpenRouter has: they do not fit into one variable of Windows.
  const models = [model(modelId), ...Array.from({ length: 400 }, (_, i) => model(`company/model-with-a-long-name-number-${String(i)}`))];
  writeFileSync(file, JSON.stringify({ connections: [{
    id: `${service}-1`, service, name: '', address: fake.baseUrl, key: secret, problem: null, checkedAt: '2026-12-24T00:00:00Z', models, suggested: {}, smallContext: null,
  }] }));
  const connections = new Connections({ file, vault: {
    available: () => Promise.resolve(true), encrypt: (key) => Promise.resolve(key), decrypt: (text) => Promise.resolve(Buffer.from(text, 'hex').toString().split(' ').at(-1) ?? ''),
  } });
  const proxy = new ModelProxy({ connections: connections.forProxy(), readKey: (id) => connections.readKey(id), admit: () => ({ count: () => undefined }) });
  await proxy.start();
  const engine = new OpenCodeEngine({ program, dataFolder: join(root, 'данные'), proxyPassword: proxy.password, connections: connections.forEngine((id) => proxy.urlFor(id)) });
  const events: EngineEvent[] = [];
  engine.onEvent((event) => events.push(event));
  try {
    fake.play({ tool: 'write', input: { filePath: join(project, 'x.txt'), content: 'да' }, thinking: 'Надо создать файл.' }, { text: 'Готово' });
    await engine.start();
    await engine.send(await engine.createSession(project, 'x'), { text: 'Создай', instruction: 'Ты работник.', connectionId: `${service}-1`, modelId });
    await expect.poll(() => events.find((event) => event.type === 'permission'), { timeout: 20_000 }).toBeDefined();
    const question = events.find((event) => event.type === 'permission');
    await engine.answerPermission(question?.id ?? '', 'once');
    await expect.poll(() => events.some((event) => event.type === 'status' && event.status === 'idle'), { timeout: 20_000 }).toBe(true);

    expect(readFileSync(join(project, 'x.txt'), 'utf8')).toBe('да');
    expect(fake.requests).toHaveLength(2);
    for (const { headers, body } of fake.requests) {
      expect(headers[format === 'anthropic' ? 'x-api-key' : 'authorization']).toBe(format === 'anthropic' ? realKey : `Bearer ${realKey}`);
      expect(body['model']).toBe(modelId);
      // Cheaper repeated reading works only when the engine marks what to keep.
      expect(JSON.stringify(body)).toContain('"cache_control":{"type":"ephemeral"}');
      // Current Claude models refuse requests with these settings.
      for (const name of ['temperature', 'top_p', 'top_k']) expect(body).not.toHaveProperty(name);
    }
    // Thoughts must come back to Claude unchanged.
    if (format === 'anthropic') expect(JSON.stringify(fake.requests[1]?.body)).toContain('{"type":"thinking","thinking":"Надо создать файл.","signature":"signed"}');
    await engine.stop();
    expect(filesContaining(root, realKey)).toEqual([]);
  } finally {
    await engine.stop();
    await proxy.stop();
    await fake.stop();
    await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
  }
});
