import http, { type IncomingHttpHeaders, type ServerResponse } from 'node:http';

export type FakeStep =
  | { text: string; delay?: number }
  /** With thinking, as current Claude models answer (Anthropic format only). */
  | { tool: string; input: Record<string, unknown>; thinking?: string }
  | { status: number; message: string }
  /** Starts an answer and never finishes it. */
  | { hang: true };

export interface FakeUsage { input: number; output: number; cacheRead: number; cacheWrite: number }
export interface FakeRequest { path: string; headers: IncomingHttpHeaders; body: Record<string, unknown> }

/** A model service on this computer that follows a script. No internet, keys or money. */
export class FakeModel {
  readonly requests: FakeRequest[] = [];
  closedEarly = 0;
  usage: FakeUsage = { input: 100, output: 20, cacheRead: 0, cacheWrite: 0 };
  /** Chooses the answer by the request, for several tasks at once; null means the next step of the script. */
  choose: (request: FakeRequest) => FakeStep | null = () => null;
  private steps: FakeStep[] = [];
  private readonly server = http.createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      this.respond({
        path: request.url ?? '', headers: request.headers,
        body: JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as Record<string, unknown>,
      }, response);
    });
  });

  constructor(readonly format: 'anthropic' | 'openai') {}

  /** Also for a server that has other addresses too. */
  respond(request: FakeRequest, response: ServerResponse): void {
    this.requests.push(request);
    response.on('close', () => { if (!response.writableFinished) this.closedEarly++; });
    void this.answer(response, this.choose(request) ?? this.steps.shift() ?? { text: 'Готово.' });
  }

  play(...steps: FakeStep[]): void {
    this.steps = steps;
    this.requests.length = 0;
  }

  async start(): Promise<void> {
    await new Promise<void>((resolve) => { this.server.listen(0, '127.0.0.1', resolve); });
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => {
      this.server.close(() => { resolve(); });
      this.server.closeAllConnections();
    });
  }

  get baseUrl(): string {
    const address = this.server.address();
    if (!address || typeof address === 'string') throw new Error('Not started');
    return `http://127.0.0.1:${String(address.port)}/v1`;
  }

  private async answer(response: ServerResponse, step: FakeStep): Promise<void> {
    if ('status' in step) {
      response.writeHead(step.status, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: step.message } }));
      return;
    }
    response.writeHead(200, { 'content-type': 'text/event-stream' });
    await (this.format === 'anthropic' ? this.anthropic(response, step) : this.openai(response, step));
  }

  private async anthropic(response: ServerResponse, step: Exclude<FakeStep, { status: number }>): Promise<void> {
    const send = (event: { type: string } & Record<string, unknown>): void => {
      response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    };
    const { input, output, cacheRead, cacheWrite } = this.usage;
    send({
      type: 'message_start',
      message: {
        id: 'msg_fake', type: 'message', role: 'assistant', model: 'fake', content: [], stop_reason: null, stop_sequence: null,
        usage: { input_tokens: input, output_tokens: 1, cache_read_input_tokens: cacheRead, cache_creation_input_tokens: cacheWrite },
      },
    });
    if ('hang' in step) return;
    let index = 0;
    if ('text' in step) {
      send({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
      for (const piece of pieces(step.text)) {
        send({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: piece } });
        if (step.delay) await wait(step.delay);
      }
    } else {
      if (step.thinking) {
        send({ type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } });
        send({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: step.thinking } });
        send({ type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'signed' } });
        send({ type: 'content_block_stop', index: 0 });
        index = 1;
      }
      send({ type: 'content_block_start', index, content_block: { type: 'tool_use', id: toolId(), name: step.tool, input: {} } });
      for (const piece of pieces(JSON.stringify(step.input))) {
        send({ type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: piece } });
      }
    }
    send({ type: 'content_block_stop', index });
    send({ type: 'message_delta', delta: { stop_reason: 'tool' in step ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: output } });
    send({ type: 'message_stop' });
    response.end();
  }

  private async openai(response: ServerResponse, step: Exclude<FakeStep, { status: number }>): Promise<void> {
    const send = (delta: object, finish: string | null = null): void => {
      response.write(`data: ${JSON.stringify({
        id: 'chatcmpl-fake', object: 'chat.completion.chunk', created: 1, model: 'fake', choices: [{ index: 0, delta, finish_reason: finish }],
      })}\n\n`);
    };
    send({ role: 'assistant', content: '' });
    if ('hang' in step) return;
    if ('text' in step) {
      for (const piece of pieces(step.text)) {
        send({ content: piece });
        if (step.delay) await wait(step.delay);
      }
    } else {
      send({ tool_calls: [{ index: 0, id: toolId(), type: 'function', function: { name: step.tool, arguments: '' } }] });
      for (const piece of pieces(JSON.stringify(step.input))) send({ tool_calls: [{ index: 0, function: { arguments: piece } }] });
    }
    send({}, 'tool' in step ? 'tool_calls' : 'stop');
    const { input, output, cacheRead } = this.usage;
    response.write(`data: ${JSON.stringify({
      id: 'chatcmpl-fake', object: 'chat.completion.chunk', created: 1, model: 'fake', choices: [],
      usage: { prompt_tokens: input + cacheRead, completion_tokens: output, total_tokens: input + cacheRead + output, prompt_tokens_details: { cached_tokens: cacheRead } },
    })}\n\ndata: [DONE]\n\n`);
    response.end();
  }
}

let toolCount = 0;
const toolId = (): string => `toolu_fake_${String(++toolCount)}`;
const wait = (ms: number): Promise<void> => new Promise((resolve) => { setTimeout(resolve, ms); });
const pieces = (text: string): string[] => text.match(/[\s\S]{1,12}/g) ?? [];
