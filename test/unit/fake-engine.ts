import type { Engine, EngineEvent, EngineMessage } from '../../src/engines/engine';
import { SessionLostError } from '../../src/engines/engine';

/** An engine without a process: the test says what happens in it. */
export class FakeEngine implements Engine {
  static sessions = 0;
  readonly sent: ({ sessionId: string } & EngineMessage)[] = [];
  readonly folders = new Map<string, string>();
  readonly answers: { id: string; decision: string; message: string | undefined }[] = [];
  readonly aborted: string[] = [];
  readonly lost = new Set<string>();
  state: 'new' | 'started' | 'stopped' = 'new';
  /** A test can hold a step here. */
  startGate: Promise<void> = Promise.resolve();
  createGate: Promise<void> = Promise.resolve();
  sendGate: Promise<void> = Promise.resolve();
  abortGate: Promise<void> = Promise.resolve();
  private readonly handlers = new Set<(event: EngineEvent) => void>();

  async start(): Promise<void> { await this.startGate; this.state = 'started'; this.emit({ type: 'engine', state: 'ready' }); }
  stop(): Promise<void> {
    if (this.state !== 'stopped') { this.state = 'stopped'; this.emit({ type: 'engine', state: 'stopped' }); }
    return Promise.resolve();
  }
  async createSession(folder: string): Promise<string> {
    await this.createGate;
    const id = `s${String(++FakeEngine.sessions)}`;
    this.folders.set(id, folder);
    return id;
  }
  async send(sessionId: string, message: EngineMessage): Promise<void> {
    if (this.lost.has(sessionId)) throw new SessionLostError('no session');
    await this.sendGate;
    this.sent.push({ sessionId, ...message });
    this.emit({ type: 'status', sessionId, status: 'working' });
  }
  async abort(sessionId: string): Promise<void> {
    this.aborted.push(sessionId);
    await this.abortGate;
    this.emit({ type: 'error', sessionId, kind: 'aborted', message: 'Aborted' });
    this.emit({ type: 'status', sessionId, status: 'idle' });
  }
  answerPermission(id: string, decision: 'once' | 'reject', message?: string): Promise<void> {
    this.answers.push({ id, decision, message });
    return Promise.resolve();
  }
  onEvent(handler: (event: EngineEvent) => void): () => void {
    this.handlers.add(handler);
    return () => { this.handlers.delete(handler); };
  }
  emit(event: EngineEvent): void { for (const handler of this.handlers) handler(event); }
  /** The worker says something and finishes. */
  finish(sessionId: string, text = 'Готово'): void {
    this.emit({ type: 'text', sessionId, partId: `${sessionId}-${String(this.sent.length)}`, text });
    this.emit({ type: 'status', sessionId, status: 'idle' });
  }
  ask(sessionId: string, id: string, action: string, details: Record<string, unknown>, patterns: string[] = []): void {
    this.emit({ type: 'permission', sessionId, id, action, patterns, details });
  }
}
