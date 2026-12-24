import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { describe, expect, it, onTestFinished } from 'vitest';
import { findEngineSettings, realFolder } from '../../src/engines/folder-guard';
import { cleanEnvironment, engineConfig, engineEnvironment } from '../../src/engines/opencode-config';
import { EventTranslator } from '../../src/engines/opencode-events';
import { RestartPolicy } from '../../src/engines/restart-policy';
import { SseReader } from '../../src/engines/sse';
import { SecretFilter } from '../../src/proxy/secret-filter';

describe('restart policy', () => {
  it('waits longer each time, then gives up, and forgets old crashes after stable work', () => {
    let time = 1_000;
    const policy = new RestartPolicy([1, 3], 60, () => time);
    const crashAfter = (work: number): number | null => { policy.started(); time += work; return policy.crashed(); };
    expect([crashAfter(5), crashAfter(5), crashAfter(5)]).toEqual([1, 3, null]);
    expect(crashAfter(60)).toBe(1);
    // A start that never became ready is not stable work, however long it took.
    time += 1_000;
    expect(policy.crashed()).toBe(3);
    expect(policy.crashed()).toBeNull();
  });
});

describe('event stream', () => {
  it('gives the same events for any chunk borders, also inside letters', () => {
    const bytes = Buffer.from(': ping\n\ndata: {"a":"привет"}\n\nevent: x\r\ndata: 1\r\ndata: 2\r\n\r\ndata: unfinished');
    for (let size = 1; size <= bytes.length; size++) {
      const events: string[] = [];
      const reader = new SseReader((data) => events.push(data));
      for (let at = 0; at < bytes.length; at += size) reader.push(bytes.subarray(at, at + size));
      expect(events, `chunks of ${String(size)}`).toEqual(['{"a":"привет"}', '1\n2']);
    }
  });
});

describe('secret filter', () => {
  it('finds the secret for any chunk borders and changes nothing else', async () => {
    const bytes = Buffer.from('начало aab aaab, aaaab конец aaa');
    for (let size = 1; size <= bytes.length; size++) {
      const chunks = Array.from({ length: Math.ceil(bytes.length / size) }, (_, i) => bytes.subarray(i * size, (i + 1) * size));
      const result = await Readable.from(chunks).pipe(new SecretFilter('aaab')).toArray() as Buffer[];
      expect(Buffer.concat(result).toString(), `chunks of ${String(size)}`).toBe('начало aab ***, a*** конец aaa');
    }
  });
});

describe('engine events', () => {
  const part = (extra: object): object => ({ sessionID: 's', part: { id: 'p', sessionID: 's', messageID: 'm', ...extra } });

  it('counts every finished step once', () => {
    const translator = new EventTranslator();
    const step = part({ type: 'step-finish', cost: 1, tokens: { input: 5, output: 7, reasoning: 0, cache: { read: 2, write: -3 } } });
    expect(translator.translate('message.part.updated', step)).toEqual([
      { type: 'usage', sessionId: 's', stepId: 'p', tokens: { input: 5, output: 7, reasoning: 0, cacheRead: 2, cacheWrite: 0 } },
    ]);
    expect(translator.translate('message.part.updated', step)).toEqual([]);
  });

  it('joins pieces of text and leaves out the text of the user', () => {
    const translator = new EventTranslator();
    translator.translate('message.updated', { info: { id: 'mine', role: 'user' } });
    expect(translator.translate('message.part.updated', { part: { id: 'u', sessionID: 's', messageID: 'mine', type: 'text', text: 'задание' } })).toEqual([]);
    expect(translator.translate('message.part.delta', { sessionID: 's', partID: 'u', field: 'text', delta: 'x' })).toEqual([]);
    translator.translate('message.part.updated', part({ type: 'text', text: '' }));
    translator.translate('message.part.delta', { sessionID: 's', partID: 'p', field: 'text', delta: 'При' });
    expect(translator.translate('message.part.delta', { sessionID: 's', partID: 'p', field: 'text', delta: 'вет' }))
      .toEqual([{ type: 'text', sessionId: 's', partId: 'p', text: 'Привет' }]);
  });

  it('survives unknown and damaged events', () => {
    const translator = new EventTranslator();
    for (const type of ['message.part.updated', 'message.updated', 'message.part.delta', 'permission.asked', 'session.status', 'new.event']) {
      for (const value of [null, undefined, 5, 'x', [], {}, { part: null }, { status: { type: 'new' } }]) expect(translator.translate(type, value)).toEqual([]);
    }
    expect(translator.translate('session.error', {})).toEqual([{ type: 'error', kind: 'other', message: 'Unknown error' }]);
  });

  it.each([['MessageAbortedError', 'aborted'], ['ProviderAuthError', 'model'], ['APIError', 'model'], ['UnknownError', 'other']])('sorts the error %s as %s', (name, kind) => {
    expect(new EventTranslator().translate('session.error', { sessionID: 's', error: { name, data: { message: 'm' } } })).toEqual([{ type: 'error', sessionId: 's', kind, message: 'm' }]);
  });
});

describe('engine settings', () => {
  it('does not hand over secrets or foreign settings from the environment', () => {
    expect(cleanEnvironment({
      Path: 'C:\\Windows', TEMP: 'x', GITHUB_TOKEN: '1', AWS_SECRET_ACCESS_KEY: '1', DB_PASSWORD: '1', ANTHROPIC_BASE_URL: '1',
      OPENCODE_CONFIG: '1', opencode_permission: '1', NODE_OPTIONS: '1', RIPGREP_CONFIG_PATH: '1', SHELL: '/bin/bash', ELECTRON_RUN_AS_NODE: '1', EMPTY: undefined,
    })).toEqual({ Path: 'C:\\Windows', TEMP: 'x' });
  });

  it('asks about everything that is not plain reading', () => {
    const config = engineConfig([], 'temporary', 'file:///plugin.js') as { permission: Record<string, unknown>; share: string; autoupdate: boolean };
    for (const action of ['*', 'edit', 'bash', 'webfetch', 'websearch', 'external_directory', 'grep']) expect(config.permission[action], action).toBe('ask');
    expect(config).toMatchObject({ share: 'disabled', autoupdate: false });
    const environment = engineEnvironment({ PATH: 'C:\\Windows' }, { dataFolder: 'D:\\данные', toolsFolder: 'D:\\tools', modelsFile: 'D:\\models.json', config, username: 'u', password: 'p' });
    expect(environment.PATH).toBe('D:\\tools;C:\\Windows');
    expect(environment.Path).toBeUndefined();
    for (const name of ['CONFIG', 'DATA', 'STATE', 'CACHE']) expect(environment[`XDG_${name}_HOME`]).toMatch(/^D:\\данные\\/);
  });
});

describe('folder guard', () => {
  const folder = (): string => {
    const path = mkdtempSync(join(tmpdir(), 'папка тест '));
    onTestFinished(() => rm(path, { recursive: true, force: true }));
    return path;
  };

  it.each(['opencode.json', 'opencode.jsonc', '.opencode/opencode.json', '.opencode/plugin/a.js', '.opencode/plugins/a.ts'])('finds %s in the folder and above it', (name) => {
    const root = realFolder(folder());
    const project = join(root, 'а', 'б');
    mkdirSync(project, { recursive: true });
    expect(findEngineSettings(project)).toBeNull();
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), '{}');
    expect(findEngineSettings(project)?.startsWith(root)).toBe(true);
    expect(findEngineSettings(root)?.startsWith(root)).toBe(true);
  });

  it('looks through links', () => {
    const root = folder();
    const project = join(root, 'настоящая', 'папка');
    const link = join(root, 'ссылка');
    mkdirSync(project, { recursive: true });
    symlinkSync(project, link, 'junction');
    expect(realFolder(link)).toBe(realpathSync.native(project));
    expect(findEngineSettings(link)).toBeNull();
    writeFileSync(join(root, 'настоящая', 'opencode.json'), '{}');
    expect(findEngineSettings(link)).toBe(join(realpathSync.native(root), 'настоящая', 'opencode.json'));
    expect(() => realFolder(join(root, 'нет такой'))).toThrow();
  });

  it('accepts an ordinary project', () => {
    const root = folder();
    mkdirSync(join(root, '.opencode'));
    writeFileSync(join(root, 'package.json'), '{}');
    writeFileSync(join(root, 'my-opencode.json'), '{}');
    expect(findEngineSettings(root)).toBeNull();
  });
});
