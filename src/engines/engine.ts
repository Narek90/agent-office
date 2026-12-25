/** What the rest of the program knows about any engine. OpenCode details stay in its adapter. */
export interface Engine {
  start(): Promise<void>;
  stop(): Promise<void>;
  createSession(folder: string, title: string): Promise<string>;
  send(sessionId: string, message: EngineMessage): Promise<void>;
  abort(sessionId: string): Promise<void>;
  answerPermission(id: string, decision: 'once' | 'reject', message?: string): Promise<void>;
  /** Returns a function that stops listening. */
  onEvent(handler: (event: EngineEvent) => void): () => void;
}

/** The engine has no such conversation any more, for example because its data was deleted. */
export class SessionLostError extends Error {}

export interface EngineMessage {
  text: string;
  /** The worker's instruction. */
  instruction?: string;
  connectionId: string;
  modelId: string;
}

export interface TokenUsage {
  input: number;
  output: number;
  reasoning: number;
  cacheRead: number;
  cacheWrite: number;
}

export type EngineState = 'starting' | 'ready' | 'restarting' | 'failed' | 'stopped';

export type EngineEvent =
  /** After "restarting" the running tasks are interrupted, but their sessions can be continued. */
  | { type: 'engine'; state: EngineState; reason?: string }
  | { type: 'status'; sessionId: string; status: 'working' | 'idle' }
  | { type: 'retry'; sessionId: string; attempt: number; message: string }
  /** The whole text of this part so far, not only the new piece. */
  | { type: 'text'; sessionId: string; partId: string; text: string }
  | {
      type: 'tool'; sessionId: string; callId: string; tool: string;
      status: 'pending' | 'running' | 'completed' | 'error';
      input: Record<string, unknown>; title?: string; error?: string;
    }
  /** Arrives once for each finished step. */
  | { type: 'usage'; sessionId: string; stepId: string; tokens: TokenUsage }
  /** May repeat with the same id after a lost connection. */
  | { type: 'permission'; sessionId: string; id: string; action: string; patterns: string[]; details: Record<string, unknown>; callId?: string }
  | { type: 'permission-answered'; sessionId: string; id: string }
  | { type: 'error'; sessionId?: string; kind: 'aborted' | 'model' | 'other'; message: string; statusCode?: number };
