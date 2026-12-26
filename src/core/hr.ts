import { SseReader } from '../engines/sse';
import { ModelProxy, type Admission } from '../proxy/model-proxy';
import { levels, type Level, type ModelInfo } from '../shared/connections';
import { longestPosition, type HrProposal } from '../shared/hr';
import type { Reason } from '../shared/office';
import type { Connections } from './connections/connections';
import { modelReason } from './tasks/reasons';

export class HrError extends Error {
  constructor(readonly problem: Reason | 'no-answer') {
    super(problem);
  }
}

const longestWait = 240_000;
/** Enough for a proposal and for thinking before it, and a ceiling for its price. */
const longestAnswer = 16_000;

const system = (language: string): string => `You are the HR agent of an office where AI workers do tasks in folders on a person's Windows computer. The person names a position, and you prepare the best possible worker for it.

Work like this:
1. Understand the position. If it is broad, take its most usual meaning.
2. Compare 4 to 6 kinds of professionals who do this job well: different specializations, schools and levels of experience. Take the strongest habit of each one.
3. Choose the best stack for the position: 4 to 8 tools, technologies, standards or methods that work well together. Prefer widely used and maintained ones. Name a version only if it matters and you are sure. Do not invent names.
4. Write the instruction for the worker.

What a worker can do: read and edit files in one project folder, run PowerShell commands and open web pages. The person may have to allow this. It cannot use programs with windows, make calls, meet people or sign documents. Programs from the stack may not be installed: the worker must check first and ask before installing anything.

The instruction is addressed to the worker and has at most 350 words: who it is, how it works step by step, which stack it uses and when, what a good result looks like, how it checks its own work, and what it must not do. An existing project keeps its own technologies: the stack is for new work. In medicine, law, money and other risky fields it must say what a licensed specialist has to confirm.

Answer with one JSON object and nothing else:
{
  "position": "short name of the position",
  "summary": "one or two plain sentences: what this worker will do for the person",
  "limits": "what this worker cannot do in this profession, in one or two plain sentences, or an empty string",
  "compared": [{ "name": "kind of professional", "text": "what was taken from them, one short sentence" }],
  "stack": [{ "name": "tool, technology or method", "text": "why it is here, one short sentence in plain words" }],
  "instruction": "the instruction",
  "mode": "look" if the worker only reads and reports, "edit" if it has to create or change files, "ask" if mistakes would be costly,
  "level": "economy" for simple short work, "regular" for most positions, "strong" for difficult reasoning or programming
}

Write all texts in ${language}. The person may not be a programmer, so everything except the instruction must be easy to understand.`;

export interface HrQuestion {
  connections: Connections;
  connectionId: string;
  model: ModelInfo;
  position: string;
  /** In English, for example "Russian". */
  language: string;
  admit: () => Admission;
  signal: AbortSignal;
}

/** One request to a model. It goes through a proxy of its own, so the key and the money are handled as everywhere else. */
export async function askHr({ connections, connectionId, model, position, language, admit, signal }: HrQuestion): Promise<HrProposal> {
  const connection = connections.forProxy().find(({ id }) => id === connectionId);
  if (!connection) throw new HrError('no-model');
  const proxy = new ModelProxy({ connections: [connection], readKey: (id) => connections.readKey(id), admit });
  await proxy.start();
  try {
    const limit = AbortSignal.timeout(longestWait);
    const text = await ask(proxy, connection, model, system(language), position, AbortSignal.any([signal, limit]))
      .catch((error: unknown) => { throw error instanceof HrError || signal.aborted ? error : new HrError('service-down'); });
    return readProposal(text, position);
  } finally {
    await proxy.stop();
    // The proxy counts a cut-off answer right after its connection has closed.
    await new Promise((done) => { setImmediate(done); });
  }
}

async function ask(proxy: ModelProxy, { id, format }: { id: string; format: 'anthropic' | 'openai' }, model: ModelInfo, instruction: string, position: string, signal: AbortSignal): Promise<string> {
  const isAnthropic = format === 'anthropic';
  const question = { role: 'user', content: `Position: ${position}` };
  const common = { model: model.id, stream: true, max_tokens: Math.min(longestAnswer, model.outputTokens ?? 8_000) };
  const response = await fetch(proxy.urlFor(id) + (isAnthropic ? '/messages' : '/chat/completions'), {
    method: 'POST', signal,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${proxy.password}`, ...(isAnthropic ? { 'anthropic-version': '2023-06-01' } : {}) },
    body: JSON.stringify(isAnthropic ? { ...common, system: instruction, messages: [question] }
      : { ...common, stream_options: { include_usage: true }, messages: [{ role: 'system', content: instruction }, question] }),
  });
  if (!response.ok) throw new HrError(modelReason({ statusCode: response.status, message: messageOf(await response.text()) }));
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
  if (failures[0] !== undefined) throw new HrError(modelReason({ message: failures[0] }));
  return text;
}

type Fields = Record<string, unknown>;
const fields = (value: unknown): Fields => (typeof value === 'object' && value !== null ? value as Fields : {});
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value as unknown[] : []);
const words = (value: unknown, longest: number): string => (typeof value === 'string' ? value.trim().slice(0, longest) : '');

function messageOf(body: string): string {
  try {
    return words(fields(fields(JSON.parse(body))['error'])['message'], 1_000);
  } catch {
    return '';
  }
}

/** These are words of a model: everything is checked, and nothing dangerous is taken from them. */
export function readProposal(answer: string, asked: string): HrProposal {
  let found: Fields;
  try {
    // Some models put the object between words or into a block of code.
    found = fields(JSON.parse(answer.slice(answer.indexOf('{'), answer.lastIndexOf('}') + 1)));
  } catch {
    throw new HrError('no-answer');
  }
  const instruction = words(found['instruction'], 8_000);
  if (instruction === '') throw new HrError('no-answer');
  const pairs = (value: unknown): { name: string; text: string }[] => list(value).map(fields)
    .map(({ name, text }) => ({ name: words(name, 100), text: words(text, 400) })).filter(({ name }) => name !== '').slice(0, 10);
  const { mode, level } = found;
  return {
    position: words(found['position'], longestPosition) || asked, summary: words(found['summary'], 600), limits: words(found['limits'], 600),
    compared: pairs(found['compared']), stack: pairs(found['stack']), instruction,
    mode: mode === 'look' || mode === 'edit' ? mode : 'ask', level: levels.includes(level as Level) ? level as Level : 'regular',
  };
}
