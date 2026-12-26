import { randomBytes } from 'node:crypto';
import type { ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { SessionLostError, type Engine, type EngineEvent, type EngineMessage } from './engine';
import { endLeftoverEngine, forgetEngine, freePort, killTree, startEngineProcess, waitForExit } from './engine-process';
import { assertSafeFolder, realFolder } from './folder-guard';
import { EngineRequestError, OpenCodeClient } from './opencode-client';
import { engineConfig, engineEnvironment, engineModels, enginePlugin, type EngineConnection } from './opencode-config';
import { EventTranslator, readPermission } from './opencode-events';
import { RestartPolicy } from './restart-policy';

export interface OpenCodeOptions {
  /** Path to opencode.exe. */
  program: string;
  /** Where the engine keeps its own data. */
  dataFolder: string;
  connections: readonly EngineConnection[];
  /** Temporary password of the model proxy, never the real key. */
  proxyPassword: string;
  restartPolicy?: RestartPolicy;
  readyTimeout?: number;
}

interface Running {
  child: ChildProcess;
  client: OpenCodeClient;
  stopListening: () => void;
  /** Folders this engine process has already opened. */
  opened: Set<string>;
}

const pause = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms); });
const inFolder = (path: string, folder: string): string => `${path}?directory=${encodeURIComponent(folder)}`;

/** The same as in scripts/engine-package.mjs, a test compares them. */
export const engineVersion = '1.19.6';

export class OpenCodeEngine implements Engine {
  private readonly handlers = new Set<(event: EngineEvent) => void>();
  private readonly folders = new Map<string, string>();
  private readonly questions = new Map<string, string>();
  private readonly approved = new Set<string>();
  private readonly policy: RestartPolicy;
  private translator = new EventTranslator();
  private running: Running | null = null;
  private child: ChildProcess | null = null;
  private restartTimer: NodeJS.Timeout | null = null;
  private wanted = false;

  constructor(private readonly options: OpenCodeOptions) {
    this.policy = options.restartPolicy ?? new RestartPolicy();
  }

  /** For tests and diagnostics. */
  get processId(): number | undefined {
    return this.running?.child.pid;
  }

  onEvent(handler: (event: EngineEvent) => void): () => void {
    this.handlers.add(handler);
    return () => { this.handlers.delete(handler); };
  }

  async start(): Promise<void> {
    if (this.wanted) throw new Error('The engine is already started');
    this.wanted = true;
    this.policy.reset();
    this.emit({ type: 'engine', state: 'starting' });
    try {
      await endLeftoverEngine(this.options.dataFolder, this.options.program);
      await this.launch();
    } catch (error) {
      if (this.isWanted()) {
        this.wanted = false;
        this.emit({ type: 'engine', state: 'failed', reason: message(error) });
      }
      throw error;
    }
  }

  async stop(): Promise<void> {
    if (!this.wanted) return;
    this.wanted = false;
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = null;
    const child = this.child;
    this.disconnect();
    if (child) await end(child);
    forgetEngine(this.options.dataFolder);
    this.emit({ type: 'engine', state: 'stopped' });
  }

  async createSession(path: string, title: string): Promise<string> {
    const folder = realFolder(path);
    const session = await this.clientFor(folder).request('POST', inFolder('/session', folder), { title }) as { id?: unknown } | null;
    if (typeof session?.id !== 'string') throw new Error('The engine did not create a session');
    this.folders.set(session.id, folder);
    return session.id;
  }

  async send(sessionId: string, message: EngineMessage): Promise<void> {
    const folder = await this.folderOf(sessionId);
    await this.clientFor(folder).request('POST', inFolder(`${sessionPath(sessionId)}/prompt_async`, folder), {
      model: { providerID: message.connectionId, modelID: message.modelId },
      ...(message.instruction ? { system: message.instruction } : {}),
      parts: [{ type: 'text', text: message.text }],
    });
  }

  async abort(sessionId: string): Promise<void> {
    const folder = await this.folderOf(sessionId);
    // Not opened since the engine started: nothing is running there, and opening it could be unsafe.
    if (!this.running?.opened.has(folder)) return;
    await this.client().request('POST', inFolder(`${sessionPath(sessionId)}/abort`, folder));
  }

  async answerPermission(id: string, decision: 'once' | 'reject', message?: string): Promise<void> {
    const folder = this.questions.get(id);
    if (folder === undefined) throw new Error('This question is no longer waiting for an answer');
    if (decision === 'once') this.approved.add(id);
    await this.client().request('POST', inFolder(`/permission/${encodeURIComponent(id)}/reply`, folder), {
      reply: decision,
      // With an explanation the worker goes on in another way instead of stopping.
      ...(decision === 'reject' ? { message: message?.trim() ? message : 'The user refused this action. Continue without it or finish.' } : {}),
    });
    this.questions.delete(id);
  }

  private async launch(): Promise<void> {
    const { program, dataFolder, connections, proxyPassword, readyTimeout = 40_000 } = this.options;
    const username = 'office';
    const password = randomBytes(32).toString('base64url');
    const port = await freePort();
    if (!this.isWanted()) throw new Error('The engine was stopped');
    const plugin = prepareFolder(dataFolder);
    const modelsFile = join(dataFolder, 'models.json');
    writeFileSync(modelsFile, JSON.stringify(engineModels(connections)));
    const toolsFolder = join(dirname(program), 'tools');
    if (existsSync(program) && !existsSync(join(toolsFolder, 'rg.exe'))) throw new Error('The search helper of the engine is missing: tools\\rg.exe');
    const child = startEngineProcess({
      program, port, folder: dataFolder,
      environment: engineEnvironment(process.env, { dataFolder, toolsFolder, modelsFile, username, password, config: engineConfig(connections, proxyPassword, pathToFileURL(plugin).href) }),
    });
    this.child = child;
    let ended: string | null = null;
    child.once('error', (error) => { ended = message(error); });
    child.once('exit', (code) => {
      ended ??= `The engine closed with code ${String(code)}`;
      if (this.child === child) this.crashed(ended);
    });

    const client = new OpenCodeClient(port, username, password);
    const deadline = Date.now() + readyTimeout;
    for (;;) {
      if (!this.isWanted()) throw new Error('The engine was stopped');
      if (hasEnded()) break;
      // The first request sometimes hangs, so each attempt is short.
      const health = await client.request('GET', '/global/health', undefined, 1_000).catch(() => null) as { healthy?: unknown } | null;
      if (health?.healthy === true) {
        this.running = { child, client, stopListening: () => undefined, opened: new Set() };
        this.translator = new EventTranslator();
        await this.listen(this.running);
        this.policy.started();
        this.emit({ type: 'engine', state: 'ready' });
        return;
      }
      if (Date.now() > deadline) {
        ended = 'The engine did not become ready in time';
        break;
      }
      await pause(150);
    }
    if (this.child === child) this.child = null;
    await end(child);
    throw new Error(ended ?? 'The engine did not start');

    function hasEnded(): boolean {
      return ended !== null;
    }
  }

  /** Keeps the event stream open; after a break asks for what could have been missed. */
  private listen(running: Running): Promise<void> {
    return new Promise((resolve) => {
      let first = true;
      const connect = (): void => {
        if (this.running !== running) {
          resolve();
          return;
        }
        running.stopListening = running.client.listen(
          () => {
            if (!first) void this.catchUp(running).catch(() => undefined);
            first = false;
            resolve();
          },
          (data) => { if (this.running === running) this.receive(data); },
          () => { setTimeout(connect, 300); },
        );
      };
      connect();
    });
  }

  private receive(data: string): void {
    let envelope: { directory?: unknown; payload?: { type?: unknown; properties?: unknown } };
    try {
      envelope = JSON.parse(data) as typeof envelope;
    } catch {
      return;
    }
    const { directory, payload } = envelope;
    if (typeof payload?.type !== 'string') return;
    if (payload.type === 'permission.replied' && this.isForeignApproval(payload.properties)) {
      this.shutDown('A permission was approved from outside the program');
      return;
    }
    for (const event of this.translator.translate(payload.type, payload.properties)) {
      if (event.type === 'permission') this.questions.set(event.id, typeof directory === 'string' ? directory : this.folders.get(event.sessionId) ?? '');
      if (event.type === 'permission-answered') this.questions.delete(event.id);
      this.emit(event);
    }
  }

  /** Refusals are harmless: the engine itself refuses the other questions of a stopped session. */
  private isForeignApproval(properties: unknown): boolean {
    const { requestID, reply } = (properties ?? {}) as { requestID?: unknown; reply?: unknown };
    return reply !== 'reject' && !(typeof requestID === 'string' && this.approved.delete(requestID));
  }

  /** Something talks to the engine behind our back: end it with everything it started. */
  private shutDown(reason: string): void {
    const child = this.child;
    this.wanted = false;
    this.disconnect();
    if (child) void end(child).catch(() => undefined);
    this.emit({ type: 'engine', state: 'failed', reason });
  }

  private async catchUp(running: Running): Promise<void> {
    for (const folder of running.opened) {
      const waiting = await running.client.request('GET', inFolder('/permission', folder));
      const statuses = await running.client.request('GET', inFolder('/session/status', folder)) as Record<string, unknown> | null;
      if (this.running !== running) return;
      for (const raw of Array.isArray(waiting) ? waiting as unknown[] : []) {
        const question = readPermission(raw);
        if (!question) continue;
        this.questions.set(question.id, folder);
        this.emit({ type: 'permission', ...question });
      }
      // The engine lists only busy sessions; the others have finished.
      for (const [sessionId, sessionFolder] of this.folders) {
        if (sessionFolder === folder) this.emit({ type: 'status', sessionId, status: statuses?.[sessionId] ? 'working' : 'idle' });
      }
    }
  }

  private crashed(reason: string): void {
    const wasReady = this.running !== null;
    this.disconnect();
    // While it is still starting, launch() reports the failure itself.
    if (!this.wanted || !wasReady) return;
    this.scheduleRestart(reason);
  }

  private scheduleRestart(reason: string): void {
    const delay = this.policy.crashed();
    if (delay === null) {
      this.wanted = false;
      forgetEngine(this.options.dataFolder);
      this.emit({ type: 'engine', state: 'failed', reason });
      return;
    }
    this.emit({ type: 'engine', state: 'restarting', reason });
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      this.launch().catch((error: unknown) => {
        if (this.isWanted()) this.scheduleRestart(message(error));
      });
    }, delay);
  }

  private disconnect(): void {
    const running = this.running;
    this.running = null;
    this.child = null;
    this.questions.clear();
    this.approved.clear();
    running?.stopListening();
  }

  private async folderOf(sessionId: string): Promise<string> {
    const known = this.folders.get(sessionId);
    if (known !== undefined) return known;
    // A session from before a restart of the program.
    const session = await this.client().request('GET', sessionPath(sessionId)).catch((error: unknown) => {
      if (error instanceof EngineRequestError && error.statusCode === 404) throw new SessionLostError(error.message);
      throw error;
    }) as { directory?: unknown } | null;
    if (typeof session?.directory !== 'string') throw new SessionLostError('The engine does not know this session');
    this.folders.set(sessionId, session.directory);
    return session.directory;
  }

  /** Opening a folder makes the engine read it, so every use is checked first. */
  private clientFor(folder: string): OpenCodeClient {
    const client = this.client();
    assertSafeFolder(folder);
    this.running?.opened.add(folder);
    return client;
  }

  private client(): OpenCodeClient {
    if (!this.running) throw new Error('The engine is not ready');
    return this.running.client;
  }

  private isWanted(): boolean {
    return this.wanted;
  }

  private emit(event: EngineEvent): void {
    for (const handler of this.handlers) {
      try {
        handler(event);
      } catch (error) {
        console.error('An engine event was not handled:', message(error));
      }
    }
  }
}

/** Writes our add-on and returns its path. */
function prepareFolder(dataFolder: string): string {
  // The engine would download this package from the internet before the first session, although our
  // add-on does not use it. It skips that when the folder says the package is already there.
  const settings = join(dataFolder, 'config', 'opencode');
  const root = JSON.stringify({ dependencies: { '@opencode-ai/plugin': '*' } });
  mkdirSync(join(settings, 'node_modules'), { recursive: true });
  writeFileSync(join(settings, 'package.json'), root);
  writeFileSync(join(settings, 'package-lock.json'), `{"lockfileVersion":3,"packages":{"":${root}}}`);
  const plugin = join(dataFolder, 'office-plugin.js');
  writeFileSync(plugin, enginePlugin);
  return plugin;
}

const sessionPath = (sessionId: string): string => `/session/${encodeURIComponent(sessionId)}`;
const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

async function end(child: ChildProcess): Promise<void> {
  if (child.pid === undefined) return;
  if (child.exitCode === null) await killTree(child.pid);
  if (!(await waitForExit(child, 5_000))) throw new Error('The engine could not be stopped');
}
