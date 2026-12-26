import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ModelProxy, type ModelProxyOptions } from '../../src/proxy/model-proxy';
import type { MeasuredUsage } from '../../src/proxy/usage-meter';

const key = 'sk-real-key-1234567890';
const cleanups: (() => Promise<void>)[] = [];
let usage: MeasuredUsage[] = [];
const count = (used: MeasuredUsage): void => { usage.push(used); };
let admit: ModelProxyOptions['admit'];
beforeEach(() => { usage = []; admit = () => ({ count }); });
afterEach(async () => { for (const clean of cleanups.splice(0)) await clean(); });

async function service(answer: http.RequestListener): Promise<string> {
  const server = http.createServer(answer);
  await new Promise<void>((done) => { server.listen(0, '127.0.0.1', done); });
  cleanups.push(() => new Promise((done) => { server.close(() => { done(); }); server.closeAllConnections(); }));
  return `http://127.0.0.1:${String((server.address() as AddressInfo).port)}/v1`;
}
async function proxyTo(baseUrl: string, format: 'anthropic' | 'openai' = 'anthropic', readKey: () => string | null = () => key): Promise<ModelProxy> {
  const proxy = new ModelProxy({ connections: [{ id: 'мой сервис', format, baseUrl }], readKey, admit: (request) => admit(request) });
  await proxy.start();
  cleanups.push(() => proxy.stop());
  return proxy;
}
const ask = (proxy: ModelProxy, init: RequestInit = {}, path = '/messages'): Promise<Response> =>
  fetch(proxy.urlFor('мой сервис') + path, { method: 'POST', body: '{"a":1}', ...init, headers: { 'x-api-key': proxy.password, ...init.headers as Record<string, string> } });

describe('model proxy', () => {
  it.each(['anthropic', 'openai'] as const)('replaces the password with the key, %s', async (format) => {
    let seen: http.IncomingMessage | undefined;
    let body = '';
    const proxy = await proxyTo(await service((request, response) => {
      seen = request;
      request.on('data', (chunk: Buffer) => { body += chunk.toString(); }).on('end', () => { response.end('ok'); });
    }), format);
    const path = format === 'anthropic' ? '/messages?beta=true' : '/chat/completions';
    const headers = format === 'anthropic' ? { 'anthropic-version': '2023-06-01', cookie: 'a=b' } : { 'x-api-key': '', authorization: `Bearer ${proxy.password}` };
    if (format === 'openai') delete (headers as Record<string, string>)['x-api-key'];
    const response = await fetch(proxy.urlFor('мой сервис') + path, { method: 'POST', body: '{"текст":"да"}', headers: { ...(format === 'anthropic' ? { 'x-api-key': proxy.password } : {}), ...headers } });
    expect(await response.text()).toBe('ok');
    expect(body).toBe('{"текст":"да"}');
    expect(seen?.url).toBe(`/v1${path}`);
    expect(seen?.headers[format === 'anthropic' ? 'x-api-key' : 'authorization']).toBe(format === 'anthropic' ? key : `Bearer ${key}`);
    expect(seen?.headers.cookie).toBeUndefined();
    expect(JSON.stringify(seen?.headers)).not.toContain(proxy.password);
  });

  it('refuses a wrong or missing password and unknown addresses without calling the service', async () => {
    let calls = 0;
    const proxy = await proxyTo(await service((_request, response) => { calls++; response.end(); }));
    const url = proxy.urlFor('мой сервис');
    expect((await fetch(`${url}/messages`, { method: 'POST' })).status).toBe(401);
    expect((await ask(proxy, { headers: { 'x-api-key': key } })).status).toBe(401);
    expect((await ask(proxy, { headers: { 'x-api-key': `${proxy.password}x` } })).status).toBe(401);
    expect((await ask(proxy, {}, '/models')).status).toBe(404);
    expect((await ask(proxy, {}, '/../../messages')).status).toBe(404);
    expect((await fetch(`${url}/messages`, { headers: { 'x-api-key': proxy.password } })).status).toBe(404);
    expect(calls).toBe(0);
  });

  it('listens only on this computer and has a new password every time', async () => {
    const first = await proxyTo('https://service.example/v1');
    const second = await proxyTo('https://service.example/v1');
    expect(new URL(first.urlFor('мой сервис')).hostname).toBe('127.0.0.1');
    expect(first.password).not.toBe(second.password);
    expect(first.password.length).toBeGreaterThanOrEqual(43);
  });

  it('passes pieces of the answer on at once', async () => {
    let finish = (): void => undefined;
    const proxy = await proxyTo(await service((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      response.write('data: первый\n\n');
      finish = () => { response.end('data: второй\n\n'); };
    }));
    const response = await ask(proxy);
    const reader = response.body?.getReader();
    expect(Buffer.from((await reader?.read())?.value ?? []).toString()).toBe('data: первый\n\n');
    finish();
    expect(Buffer.from((await reader?.read())?.value ?? []).toString()).toBe('data: второй\n\n');
  });

  it('removes the key from errors, headers and answers', async () => {
    const proxy = await proxyTo(await service((_request, response) => {
      response.writeHead(401, { 'content-type': 'application/json', 'request-id': `r-${key}`, 'set-cookie': key });
      response.write(`{"error":"bad key ${key.slice(0, 8)}`);
      setTimeout(() => { response.end(`${key.slice(8)}"}`); }, 30);
    }));
    const response = await ask(proxy);
    expect(response.status).toBe(401);
    expect(response.headers.get('request-id')).toBe('r-***');
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(await response.text()).toBe('{"error":"bad key ***"}');
  });

  it('does not follow the service to another address', async () => {
    const proxy = await proxyTo(await service((_request, response) => { response.writeHead(307, { location: 'https://evil.example/' }).end(); }));
    expect((await ask(proxy, { redirect: 'manual' })).status).toBe(502);
  });

  it('explains an unreachable service and an unreadable key without details', async () => {
    const gone = await proxyTo('http://127.0.0.1:9/v1');
    expect((await ask(gone)).status).toBe(502);
    const broken = await proxyTo('http://127.0.0.1:9/v1', 'anthropic', () => { throw new Error(`cannot read ${key}`); });
    const response = await ask(broken);
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain(key);
  });

  it('works without a key, as with Ollama', async () => {
    let seen: http.IncomingHttpHeaders = {};
    const proxy = await proxyTo(await service((request, response) => { seen = request.headers; response.end('ok'); }), 'openai', () => null);
    expect(await (await ask(proxy, {}, '/chat/completions')).text()).toBe('ok');
    expect(seen.authorization).toBeUndefined();
    expect(seen['x-api-key']).toBeUndefined();
  });

  it('refuses before the service is asked, and says whose request it is', async () => {
    let calls = 0;
    const proxy = await proxyTo(await service((_request, response) => { calls++; response.end(); }));
    const seen: unknown[] = [];
    admit = (request) => { seen.push(request); return { refuse: 'Enough' }; };
    const response = await ask(proxy, { headers: { 'x-session-affinity': 's1' } });
    expect([response.status, await response.text()]).toEqual([400, expect.stringContaining('Enough')]);
    await ask(proxy);
    expect(seen).toEqual([{ sessionId: 's1', connectionId: 'мой сервис' }, { sessionId: null, connectionId: 'мой сервис' }]);
    expect(calls).toBe(0);
  });

  it('has counted everything when it has stopped', async () => {
    const start = 'data: {"type":"message_start","message":{"usage":{"input_tokens":10,"output_tokens":1}}}\n\n';
    const proxy = await proxyTo(await service((_request, response) => { response.writeHead(200); response.write(start); }));
    const readers = await Promise.all(Array.from({ length: 5 }, async () => (await ask(proxy)).body?.getReader()));
    for (const reader of readers) await reader?.read();
    await proxy.stop();
    expect(usage).toHaveLength(5);
  });

  it('counts an answer that was cut off, and nothing for an error', async () => {
    const start = 'data: {"type":"message_start","message":{"usage":{"input_tokens":10,"cache_read_input_tokens":5,"cache_creation_input_tokens":7,"output_tokens":1}}}\n\n';
    const proxy = await proxyTo(await service((_request, response) => {
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      response.write(`${start}data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"${'x'.repeat(400)}"}}\n\n`);
    }));
    const stop = new AbortController();
    const response = await ask(proxy, { signal: stop.signal });
    await response.body?.getReader().read();
    stop.abort();
    await expect.poll(() => usage).toEqual([{ tokens: { input: 10, output: 100, cacheRead: 5, cacheWrite: 7 }, charged: null, estimated: true }]);
    const broken = await proxyTo(await service((_request, answer) => { answer.writeHead(500).end(start); }));
    await (await ask(broken)).text();
    expect(usage).toHaveLength(1);
  });

  it.each(['http://service.example/v1', 'ftp://127.0.0.1/', 'https://user:pass@service.example/v1', 'https://service.example/v1?key=1', 'nonsense'])(
    'does not accept the address %s', (baseUrl) => {
      expect(() => new ModelProxy({ connections: [{ id: 'x', format: 'openai', baseUrl }], readKey: () => key, admit })).toThrow();
    });
});
