import http, { type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { FakeModel } from './fake-model';

export const goodKey = 'sk-good-key-ONLY-FOR-TESTS-81b2c4';

type Reply = [status: number, body: unknown];
interface Call { method: string; path: string; headers: IncomingHttpHeaders; body: Record<string, unknown> }

const line = (id: string, name: string, family: string, lifecycle = 'active'): object =>
  ({ type: 'model', id, display_name: name, line: family, lifecycle, max_input_tokens: 1_000_000, max_tokens: 128_000 });
const routed = (id: string, extra: object = {}): object => ({
  id, name: id, created: 1, context_length: 200_000, pricing: { prompt: '0.000002', completion: '0.00001', input_cache_read: '0.0000001', input_cache_write: '0.0000025' },
  architecture: { output_modalities: ['text'] }, top_provider: { max_completion_tokens: 64_000 }, supported_parameters: ['tools'], endpoints: ['/api/v1/chat/completions'], ...extra,
});

/** Anthropic, OpenRouter, Ollama and one more service on this computer, with answers in the form of their documentation. */
export class FakeServices {
  readonly calls: Call[] = [];
  key = goodKey;
  /** Replaces the answer for an address that ends like this. */
  readonly answers = new Map<string, Reply>();
  delay = 0;
  /** Answers the engine when a worker talks to Anthropic. */
  readonly model = new FakeModel('anthropic');
  private readonly server = http.createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const path = (request.url ?? '').split('?')[0] ?? '';
      const call = { method: request.method ?? '', path, headers: request.headers, body: JSON.parse(Buffer.concat(chunks).toString() || '{}') as Record<string, unknown> };
      if (path === '/anthropic/v1/messages' && call.body['stream'] === true) {
        this.model.respond(call, response);
        return;
      }
      this.calls.push(call);
      const [status, body] = [...this.answers].find(([end]) => path.endsWith(end))?.[1] ?? this.answer(call);
      setTimeout(() => { response.writeHead(status, { 'content-type': 'application/json', connection: 'close' }).end(typeof body === 'string' ? body : JSON.stringify(body)); }, this.delay);
    });
  });

  async start(): Promise<void> {
    await new Promise<void>((done) => { this.server.listen(0, '127.0.0.1', done); });
  }

  async stop(): Promise<void> {
    if (!this.server.listening) return;
    await new Promise<void>((done) => { this.server.close(() => { done(); }); this.server.closeAllConnections(); });
  }

  get addresses(): { anthropic: string; openrouter: string; ollama: string } {
    return { anthropic: `${this.root}/anthropic/v1`, openrouter: `${this.root}/openrouter/api/v1`, ollama: `${this.root}/ollama/v1` };
  }

  get root(): string {
    return `http://127.0.0.1:${String((this.server.address() as AddressInfo).port)}`;
  }

  private answer({ path, headers, body }: Call): Reply {
    const bearer = headers.authorization === `Bearer ${this.key}`;
    switch (path) {
      case '/anthropic/v1/models':
        return headers['x-api-key'] === this.key ? [200, { data: [
          line('claude-opus-9', 'Claude Opus 9', 'opus'), line('claude-opus-5-6', 'Claude Opus 5.6', 'opus'), line('claude-sonnet-5-6', 'Claude Sonnet 5.6', 'sonnet'),
          line('claude-haiku-5-5', 'Claude Haiku 5.5', 'haiku'), line('claude-haiku-4-5-20251001', 'Claude Haiku 4.5', 'haiku', 'deprecated'),
        ] }] : [401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }];
      case '/anthropic/v1/messages':
        return [200, { type: 'message', content: [] }];
      case '/openrouter/api/v1/key':
        return bearer ? [200, { data: { limit: null, limit_remaining: null } }] : [401, { error: { message: 'User not found.', code: 401 } }];
      case '/openrouter/api/v1/credits':
        return [200, { data: { total_credits: 10, total_usage: 2.5 } }];
      case '/openrouter/api/v1/models':
        return [200, { data: [
          routed('anthropic/claude-sonnet-5.5', { created: 5 }), routed('anthropic/claude-sonnet-5.6', { created: 9 }), routed('anthropic/claude-sonnet-5.6:batch', { created: 10 }),
          routed('anthropic/claude-haiku-5.5', { created: 8 }), routed('some/free:free', { pricing: { prompt: '0', completion: '0' } }), routed('some/depends', { pricing: { prompt: '-1', completion: '-1' } }),
          routed('some/no-tools', { supported_parameters: ['stop'] }), routed('some/pictures', { architecture: { output_modalities: ['text', 'image'] } }),
          routed('some/gone', { expiration_date: '2020-01-01' }), routed('some/other-api', { endpoints: ['/api/v1/responses'] }),
          routed('some/by-hour', { pricing: { prompt: '0.00000015', completion: '0.0000006', input_cache_read: '0.000000003', overrides: [
            { utc_days: ['monday'], utc_start: 100, prompt: '0.0000003', completion: '0.0000012', input_cache_read: '0.000000006' }] } }),
          routed('some/long', { pricing: { prompt: '0.000008', completion: '0.00004', overrides: [{ min_prompt_tokens: 272_000, prompt: '0.000016', completion: '0.00006' }] } }),
        ] }];
      case '/ollama/api/tags':
        return [200, { models: [{ model: 'qwen4:8b' }, { model: 'old-talker' }, { model: 'big:cloud', remote_host: 'https://ollama.com' }] }];
      case '/ollama/api/show':
        return [200, { capabilities: body['model'] === 'old-talker' ? ['completion'] : ['completion', 'tools'], model_info: { 'qwen4.context_length': 131_072 } }];
      case '/ollama/api/ps':
        return [200, { models: [] }];
      case '/other/v1/models':
        return bearer ? [200, { data: [{ id: 'text-embedding' }, { id: 'mayak-1' }] }] : [401, { error: { message: 'no' } }];
      case '/other/v1/chat/completions':
        return bearer ? [200, { choices: [] }] : [401, { error: { message: 'no' } }];
      default:
        return [404, { error: { message: 'not found' } }];
    }
  }
}
