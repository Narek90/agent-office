import type { EngineEvent } from './engine';

type Fields = Record<string, unknown>;
const object = (value: unknown): Fields => (typeof value === 'object' && value !== null ? value as Fields : {});
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const count = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0);

export interface PermissionQuestion { id: string; sessionId: string; action: string; patterns: string[]; details: Fields; callId?: string }

export function readPermission(raw: unknown): PermissionQuestion | null {
  const p = object(raw);
  if (!text(p['id']) || !text(p['sessionID'])) return null;
  return {
    id: text(p['id']), sessionId: text(p['sessionID']), action: text(p['permission']),
    patterns: Array.isArray(p['patterns']) ? p['patterns'].filter((x) => typeof x === 'string') : [],
    details: object(p['metadata']),
    ...(text(object(p['tool'])['callID']) ? { callId: text(object(p['tool'])['callID']) } : {}),
  };
}

/** Turns OpenCode events into ours. Remembers only what is needed to drop repeats and the user's own text. */
export class EventTranslator {
  private readonly userMessages = new Set<string>();
  private readonly countedSteps = new Set<string>();
  private readonly texts = new Map<string, string>();

  translate(type: string, rawProperties: unknown): EngineEvent[] {
    const p = object(rawProperties);
    const sessionId = text(p['sessionID']);
    switch (type) {
      case 'session.status': {
        const status = object(p['status']);
        if (status['type'] === 'busy') return [{ type: 'status', sessionId, status: 'working' }];
        if (status['type'] === 'idle') return [{ type: 'status', sessionId, status: 'idle' }];
        if (status['type'] === 'retry') {
          return [{ type: 'retry', sessionId, attempt: count(status['attempt']), message: text(status['message']) }];
        }
        return [];
      }
      case 'message.updated': {
        const info = object(p['info']);
        if (info['role'] === 'user') this.userMessages.add(text(info['id']));
        return [];
      }
      case 'message.part.updated': return this.part(object(p['part']));
      case 'message.part.delta': {
        const partId = text(p['partID']);
        const before = this.texts.get(partId);
        if (p['field'] !== 'text' || before === undefined) return [];
        return [this.saveText(sessionId, partId, before + text(p['delta']))];
      }
      case 'permission.asked': {
        const question = readPermission(p);
        return question ? [{ type: 'permission', ...question }] : [];
      }
      case 'permission.replied': return [{ type: 'permission-answered', sessionId, id: text(p['requestID']) }];
      case 'session.error': {
        const error = object(p['error']);
        const data = object(error['data']);
        const name = text(error['name']);
        const kind = name === 'MessageAbortedError' ? 'aborted'
          : ['APIError', 'ProviderAuthError', 'ContextOverflowError', 'MessageOutputLengthError', 'ContentFilterError'].includes(name) ? 'model' : 'other';
        return [{
          type: 'error', kind, message: text(data['message']) || name || 'Unknown error',
          ...(sessionId ? { sessionId } : {}),
          ...(typeof data['statusCode'] === 'number' ? { statusCode: data['statusCode'] } : {}),
        }];
      }
      default: return [];
    }
  }

  private part(part: Fields): EngineEvent[] {
    const sessionId = text(part['sessionID']);
    const partId = text(part['id']);
    if (this.userMessages.has(text(part['messageID']))) return [];
    if (part['type'] === 'text') return [this.saveText(sessionId, partId, text(part['text']))];
    if (part['type'] === 'tool') {
      const state = object(part['state']);
      const status = state['status'];
      if (status !== 'pending' && status !== 'running' && status !== 'completed' && status !== 'error') return [];
      return [{
        type: 'tool', sessionId, callId: text(part['callID']), tool: text(part['tool']), status, input: object(state['input']),
        ...(typeof state['title'] === 'string' ? { title: state['title'] } : {}),
        ...(typeof state['error'] === 'string' ? { error: state['error'] } : {}),
      }];
    }
    if (part['type'] === 'step-finish') {
      if (this.countedSteps.has(partId)) return [];
      this.countedSteps.add(partId);
      const tokens = object(part['tokens']);
      const cache = object(tokens['cache']);
      return [{
        type: 'usage', sessionId, stepId: partId,
        tokens: {
          input: count(tokens['input']), output: count(tokens['output']), reasoning: count(tokens['reasoning']),
          cacheRead: count(cache['read']), cacheWrite: count(cache['write']),
        },
      }];
    }
    return [];
  }

  private saveText(sessionId: string, partId: string, value: string): EngineEvent {
    this.texts.set(partId, value);
    return { type: 'text', sessionId, partId, text: value };
  }
}
