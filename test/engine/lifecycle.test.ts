import { spawn } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { killTree } from '../../src/engines/engine-process';
import { RestartPolicy } from '../../src/engines/restart-policy';
import { program, TestOffice } from './office';

let office: TestOffice;
afterEach(async () => { await office.close(); });

const alive = (pid: number): boolean => {
  try { return process.kill(pid, 0); } catch { return false; }
};
const states = (): string[] => office.events.flatMap((event) => (event.type === 'engine' ? [event.state] : []));

describe('starting, crashing and stopping', () => {
  it('restarts after a crash and continues the same session', async () => {
    office = await TestOffice.open('anthropic', { restartPolicy: new RestartPolicy([100, 100]) });
    const { engine, model, project } = office;
    model.play({ text: 'Первый ответ' }, { text: 'Второй ответ' });
    await engine.start();
    const session = await engine.createSession(project, 'Сбой');
    await engine.send(session, office.message('Первый вопрос'));
    await office.waitFor('status', (event) => event.status === 'idle');

    const before = engine.processId ?? 0;
    const from = office.events.length;
    await killTree(before);
    await office.waitFor('engine', (event) => event.state === 'ready', from);
    expect(states()).toEqual(['starting', 'ready', 'restarting', 'ready']);
    expect(engine.processId).not.toBe(before);

    await engine.send(session, office.message('Второй вопрос'));
    await office.waitFor('text', (event) => event.text === 'Второй ответ', from);
    expect(JSON.stringify(model.requests[1]?.body)).toContain('Первый ответ');
  });

  it('gives up after the last attempt and can be started again by hand', async () => {
    office = await TestOffice.open('anthropic', { restartPolicy: new RestartPolicy([]) });
    const { engine } = office;
    await engine.start();
    await killTree(engine.processId ?? 0);
    await office.waitFor('engine', (event) => event.state === 'failed');
    await expect(engine.createSession(office.project, 'x')).rejects.toThrow('not ready');
    await engine.start();
    expect(states()).toEqual(['starting', 'ready', 'failed', 'starting', 'ready']);
  });

  it('stops together with a running command', async () => {
    office = await TestOffice.open();
    const { engine, model, project } = office;
    const node = process.execPath.replaceAll('\\', '/');
    model.play({ tool: 'bash', input: { command: `& '${node}' -e "require('fs').writeFileSync('pid.txt', String(process.pid)); setTimeout(() => {}, 60000)"`, description: 'long' } });
    await engine.start();
    await engine.send(await engine.createSession(project, 'Долго'), office.message('Жди'));
    await engine.answerPermission((await office.waitFor('permission')).id, 'once');
    const file = join(project, 'pid.txt');
    await expect.poll(() => existsSync(file), { timeout: 15_000 }).toBe(true);
    const { readFileSync } = await import('node:fs');
    await expect.poll(() => readFileSync(file, 'utf8')).not.toBe('');
    const command = Number(readFileSync(file, 'utf8'));
    const enginePid = engine.processId ?? 0;
    expect(alive(command)).toBe(true);
    await engine.stop();
    await expect.poll(() => alive(command), { timeout: 5_000 }).toBe(false);
    expect(alive(enginePid)).toBe(false);
  });

  it('shuts the engine down when somebody else approves a question', async () => {
    office = await TestOffice.open();
    const { engine, model, project } = office;
    const file = join(project, 'x.txt');
    model.play({ tool: 'write', input: { filePath: file, content: 'x' } });
    await engine.start();
    const pid = engine.processId ?? 0;
    await engine.send(await engine.createSession(project, 'Подмена'), office.message('Пиши'));
    const { id } = await office.waitFor('permission');
    // What a command with a stolen password would do.
    const { client } = (engine as unknown as { running: { client: { request(method: string, path: string, body: object): Promise<unknown> } } }).running;
    await client.request('POST', `/permission/${id}/reply?directory=${encodeURIComponent(project)}`, { reply: 'once' }).catch(() => undefined);
    const failed = await office.waitFor('engine', (event) => event.state === 'failed');
    expect(failed.reason).toContain('outside the program');
    await expect.poll(() => alive(pid), { timeout: 5_000 }).toBe(false);
  });

  it('ends an engine left after the program was killed, but nobody else\'s process', async () => {
    office = await TestOffice.open('anthropic', { restartPolicy: new RestartPolicy([]) });
    const { engine, data } = office;
    await engine.start();
    const leftover = engine.processId ?? 0;
    // A second program start with the same data folder, as after a crash of the first one.
    const { endLeftoverEngine } = await import('../../src/engines/engine-process');
    await endLeftoverEngine(data, program);
    await expect.poll(() => alive(leftover), { timeout: 5_000 }).toBe(false);

    const stranger = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { stdio: 'ignore' });
    try {
      writeFileSync(join(data, 'engine.pid'), JSON.stringify({ pid: stranger.pid, port: 1 }));
      await endLeftoverEngine(data, program);
      expect(alive(stranger.pid ?? 0)).toBe(true);
      expect(existsSync(join(data, 'engine.pid'))).toBe(false);
    } finally {
      stranger.kill();
    }
  });

  it('explains a missing engine file', async () => {
    office = await TestOffice.open('anthropic', { program: join(process.cwd(), 'engine', 'no-such-file.exe') });
    await expect(office.engine.start()).rejects.toThrow('ENOENT');
    expect(states()).toEqual(['starting', 'failed']);
  });
});
