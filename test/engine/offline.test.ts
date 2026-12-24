import { writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { TestOffice } from './office';

let office: TestOffice;
afterEach(async () => { await office.close(); vi.unstubAllEnvs(); });

it('the engine works and searches files without trying to reach the internet', async () => {
  const attempts: string[] = [];
  // Everything that is not on this computer would have to go through this trap.
  const trap = http.createServer((request, response) => { attempts.push(request.url ?? ''); response.writeHead(403).end(); });
  trap.on('connect', (request, socket) => {
    socket.on('error', () => undefined);
    attempts.push(request.url ?? ''); socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
  });
  await new Promise<void>((done) => { trap.listen(0, '127.0.0.1', done); });
  try {
    const address = `http://127.0.0.1:${String((trap.address() as AddressInfo).port)}`;
    for (const name of ['HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy']) vi.stubEnv(name, address);
    for (const name of ['NO_PROXY', 'no_proxy']) vi.stubEnv(name, '127.0.0.1,localhost');
    office = await TestOffice.open();
    const { engine, model, project } = office;
    writeFileSync(join(project, 'найди меня.txt'), 'x');
    model.play({ tool: 'glob', input: { pattern: '*.txt' } }, { tool: 'webfetch', input: { url: 'http://trap-check.example/', format: 'text' } }, { text: 'Готово' });
    await engine.start();
    await engine.send(await engine.createSession(project, 'Без интернета'), office.message('Привет'));
    const question = await office.waitFor('permission');
    expect(attempts).toEqual([]);
    expect(JSON.stringify(model.requests.at(-1)?.body)).toContain('найди меня.txt');
    // Proves that the trap works: this request was allowed, so it must land there.
    await engine.answerPermission(question.id, 'once');
    await office.waitFor('status', (event) => event.status === 'idle');
    expect(attempts.length).toBeGreaterThan(0);
    expect(attempts.every((url) => url.includes('trap-check.example'))).toBe(true);
  } finally {
    await new Promise<void>((done) => { trap.close(() => { done(); }); trap.closeAllConnections(); });
  }
});
