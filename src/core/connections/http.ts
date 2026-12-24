import type { Problem } from '../../shared/connections';

export class ConnectionProblem extends Error {
  constructor(readonly problem: Problem) {
    super(problem);
  }
}

export interface Answer { status: number; body: unknown }

const tooLarge = 30_000_000;
const noInternet = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH', 'ENETDOWN', 'EADDRNOTAVAIL']);

/** One request to a model service. Every failure becomes a problem that can be explained to the person. */
export async function ask(url: string, options: { headers?: Record<string, string>; json?: unknown; timeout?: number } = {}): Promise<Answer> {
  const { headers = {}, json, timeout = 20_000 } = options;
  try {
    const response = await fetch(url, {
      method: json === undefined ? 'GET' : 'POST',
      headers: { accept: 'application/json', ...headers, ...(json === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(json === undefined ? {} : { body: JSON.stringify(json) }),
      // A redirect could carry the key to another server.
      redirect: 'manual',
      signal: AbortSignal.timeout(timeout),
    });
    return { status: response.status, body: parse(await read(response)) };
  } catch (error) {
    if (error instanceof ConnectionProblem) throw error;
    // The original error is dropped on purpose: its text may contain headers.
    throw new ConnectionProblem(explain(error));
  }
}

async function read(response: Response): Promise<string> {
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  for await (const chunk of (response.body ?? []) as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > tooLarge) throw new ConnectionProblem('unexpected');
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function explain(error: unknown): Problem {
  if (error instanceof Error && error.name === 'TimeoutError') return 'service-down';
  const code = codeOf(error);
  if (noInternet.has(code)) return 'no-internet';
  if (/CERT|SSL|TLS|SELF_SIGNED|UNABLE_TO_/.test(code)) return 'certificate';
  return 'service-down';
}

function codeOf(error: unknown): string {
  for (let current = error; current instanceof Error; current = current.cause) {
    const { code } = current as NodeJS.ErrnoException;
    if (typeof code === 'string') return code;
  }
  return '';
}
