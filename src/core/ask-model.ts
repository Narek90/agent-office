import { SseReader } from '../engines/sse';
import { ModelProxy, type Admission } from '../proxy/model-proxy';
import type { ModelInfo } from '../shared/connections';
import type { Reason } from '../shared/office';
import type { Connections } from './connections/connections';
import { modelReason } from './tasks/reasons';

export class AnswerError extends Error {
  constructor(readonly problem: Reason | 'no-answer') {
    super(problem);
  }
}

const longestWait = 240_000;
/** Enough for a plan or a proposal and for thinking before it, and a ceiling for its price. */
const longestAnswer = 16_000;

export interface ModelQuestion {
  connections: Connections;
  connectionId: string;
  model: ModelInfo;
  admit: () => Admission;
  signal: AbortSignal;
}

/** One request to a model, without the engine. It goes through a proxy of its own, so the key and the money are handled as everywhere else. */
export async function askModel({ connections, connectionId, model, admit, signal }: ModelQuestion, instruction: string, question: string): Promise<string> {
  const connection = connections.forProxy().find(({ id }) => id === connectionId);
  if (!connection) throw new AnswerError('no-model');
  const proxy = new ModelProxy({ connections: [connection], readKey: (id) => connections.readKey(id), admit });
  await proxy.start();
  try {
    return await ask(proxy, connection, model, instruction, question, AbortSignal.any([signal, AbortSignal.timeout(longestWait)]));
  } catch (error) {
    throw error instanceof AnswerError || signal.aborted ? error : new AnswerError('service-down');
  } finally {
    await proxy.stop();
    // The proxy counts a cut-off answer right after its connection has closed.
    await new Promise((done) => { setImmediate(done); });
  }
}

async function ask(proxy: ModelProxy, { id, format }: { id: string; format: 'anthropic' | 'openai' }, model: ModelInfo, instruction: string, words: string, signal: AbortSignal): Promise<string> {
  const isAnthropic = format === 'anthropic';
  const question = { role: 'user', content: words };
  const common = { model: model.id, stream: true, max_tokens: Math.min(longestAnswer, model.outputTokens ?? 8_000) };
  const response = await fetch(proxy.urlFor(id) + (isAnthropic ? '/messages' : '/chat/completions'), {
    method: 'POST', signal,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${proxy.password}`, ...(isAnthropic ? { 'anthropic-version': '2023-06-01' } : {}) },
    body: JSON.stringify(isAnthropic ? { ...common, system: instruction, messages: [question] }
      : { ...common, stream_options: { include_usage: true }, messages: [{ role: 'system', content: instruction }, question] }),
  });
  if (!response.ok) throw new AnswerError(modelReason({ statusCode: response.status, message: messageOf(await response.text()) }));
  let text = '';
  const failures: string[] = [];
  const reader = new SseReader((data) => {
    let event: Fields;
    try {
      event = fields(JSON.parse(data));
    } catch {
      return;
    }
    // A service may break down in the middle of an answer that began well.
    if (event['error']) failures.push(messageOf(data));
    const delta = isAnthropic ? fields(event['delta'])['text'] : fields(fields(list(event['choices'])[0])['delta'])['content'];
    if (typeof delta === 'string') text += delta;
  });
  for await (const chunk of (response.body ?? []) as AsyncIterable<Uint8Array>) reader.push(chunk);
  if (failures[0] !== undefined) throw new AnswerError(modelReason({ message: failures[0] }));
  return text;
}

export type Fields = Record<string, unknown>;
export const fields = (value: unknown): Fields => (typeof value === 'object' && value !== null ? value as Fields : {});
export const list = (value: unknown): unknown[] => (Array.isArray(value) ? value as unknown[] : []);
export const words = (value: unknown, longest: number): string => (typeof value === 'string' ? value.trim().slice(0, longest) : '');

/** Some models put the object between words or into a block of code. */
export function readObject(answer: string): Fields {
  try {
    return fields(JSON.parse(answer.slice(answer.indexOf('{'), answer.lastIndexOf('}') + 1)));
  } catch {
    throw new AnswerError('no-answer');
  }
}

function messageOf(body: string): string {
  try {
    return words(fields(fields(JSON.parse(body))['error'])['message'], 1_000);
  } catch {
    return '';
  }
}
