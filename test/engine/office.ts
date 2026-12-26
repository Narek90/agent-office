import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { EngineEvent, EngineMessage } from '../../src/engines/engine';
import { OpenCodeEngine, type OpenCodeOptions } from '../../src/engines/opencode';
import { ModelProxy } from '../../src/proxy/model-proxy';
import type { MeasuredUsage } from '../../src/proxy/usage-meter';
import { FakeModel } from '../fake-models/fake-model';

export const program = resolve('engine/opencode.exe');
/** Looks like a real key and is unique, so that it can be searched for everywhere. */
export const realKey = 'sk-ant-FAKE-KEY-ONLY-FOR-TESTS-5b1f0c7e9d';

export type EventOf<T extends EngineEvent['type']> = Extract<EngineEvent, { type: T }>;

/** The real engine, the proxy and a fake model in one temporary folder with Cyrillic and spaces. */
export class TestOffice {
  readonly events: EngineEvent[] = [];

  private constructor(
    readonly root: string, readonly project: string, readonly data: string,
    readonly model: FakeModel, readonly proxy: ModelProxy, readonly engine: OpenCodeEngine,
    /** What the proxy has seen: whose requests, and how much they used. */
    readonly sessions: (string | null)[], readonly usage: MeasuredUsage[],
  ) {
    engine.onEvent((event) => this.events.push(event));
  }

  static async open(format: 'anthropic' | 'openai' = 'anthropic', options: Partial<OpenCodeOptions> = {}): Promise<TestOffice> {
    // The full path, as the engine tells it to a model: on some computers tmpdir() is a short name.
    const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'движок тест ')));
    const project = join(root, 'Мой проект');
    const data = join(root, 'данные движка');
    mkdirSync(project);
    const model = new FakeModel(format);
    await model.start();
    const sessions: (string | null)[] = [];
    const usage: MeasuredUsage[] = [];
    const proxy = new ModelProxy({ connections: [{ id: 'test', format, baseUrl: model.baseUrl }], readKey: () => realKey, admit: ({ sessionId }) => { sessions.push(sessionId); return { count: (used) => { usage.push(used); } }; } });
    await proxy.start();
    const engine = new OpenCodeEngine({
      program, dataFolder: data, proxyPassword: proxy.password,
      connections: [{ id: 'test', format, proxyUrl: proxy.urlFor('test'), models: [{ id: 'fake', contextTokens: 100_000, outputTokens: 8_000 }] }],
      ...options,
    });
    return new TestOffice(root, project, data, model, proxy, engine, sessions, usage);
  }

  message(text: string): EngineMessage {
    return { text, instruction: 'Ты работник для проверки.', connectionId: 'test', modelId: 'fake' };
  }

  async waitFor<T extends EngineEvent['type']>(type: T, matches: (event: EventOf<T>) => boolean = () => true, from = 0, timeout = 20_000): Promise<EventOf<T>> {
    const deadline = Date.now() + timeout;
    for (;;) {
      const found = this.events.slice(from).find((event): event is EventOf<T> => event.type === type && matches(event as EventOf<T>));
      if (found) return found;
      if (Date.now() > deadline) throw new Error(`No "${type}" event. Last events: ${JSON.stringify(this.events.slice(-12), null, 1)}`);
      await new Promise((done) => { setTimeout(done, 25); });
    }
  }

  async close(): Promise<void> {
    await this.engine.stop();
    await this.proxy.stop();
    await this.model.stop();
    await rm(this.root, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
    if (existsSync(this.root)) throw new Error('The test folder was not removed');
  }
}

export function filesContaining(folder: string, secret: string): string[] {
  const needles = [Buffer.from(secret), Buffer.from(secret, 'utf16le'), Buffer.from(Buffer.from(secret).toString('base64').replace(/=+$/, '').slice(0, -2))];
  return readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name)).filter((file) => {
      const content = readFileSync(file);
      return needles.some((needle) => content.includes(needle));
    });
}
