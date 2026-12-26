import { Transform, type TransformCallback } from 'node:stream';
import { SseReader } from '../engines/sse';
import type { Tokens } from '../shared/spending';

export interface MeasuredUsage {
  tokens: Tokens;
  /** Dollars that the service says it took for this request, if it says so. */
  charged: number | null;
  /** The answer was cut off, or the service did not count: a part is our guess by the length of the text. */
  estimated: boolean;
}

type Fields = Record<string, unknown>;
const object = (value: unknown): Fields => (typeof value === 'object' && value !== null ? value as Fields : {});
const list = (value: unknown): Fields[] => (Array.isArray(value) ? value.map(object) : []);
const count = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null);
/** Roughly four bytes in a token, for any language. */
const guess = (bytes: number): number => Math.ceil(bytes / 4);

/** Lets an answer through unchanged and reads from it how much was used. The service counts, not the engine: a stopped answer costs money too. */
export class UsageMeter extends Transform {
  private readonly reader = new SseReader((data) => { this.learnFrom(data); });
  private readonly known: Partial<Tokens> = {};
  private charged: number | null = null;
  private writtenBytes = 0;
  /** An error instead of an answer costs nothing. */
  private began = false;
  private counted = false;
  private finished = false;
  private reported = false;

  constructor(private readonly format: 'anthropic' | 'openai', private readonly requestBytes: number, private readonly onUsage: (usage: MeasuredUsage) => void) {
    super();
  }

  override _transform(chunk: Buffer, _encoding: BufferEncoding, done: TransformCallback): void {
    try {
      this.reader.push(chunk);
    } catch (error) {
      console.error('Usage could not be read from an answer:', error instanceof Error ? error.message : error);
    }
    done(null, chunk);
  }

  /** Before the end reaches the engine, so the next request is already checked against the new sum. */
  override _flush(done: TransformCallback): void {
    this.report();
    done();
  }

  override _destroy(error: Error | null, done: (error?: Error | null) => void): void {
    this.report();
    done(error);
  }

  private report(): void {
    if (this.reported || !this.began) return;
    this.reported = true;
    const complete = this.counted && this.finished;
    const { input, output = 0, cacheRead = 0, cacheWrite = 0 } = this.known;
    try {
      this.onUsage({
        tokens: { input: input ?? guess(this.requestBytes), output: complete ? output : Math.max(output, guess(this.writtenBytes)), cacheRead, cacheWrite },
        charged: complete ? this.charged : null, estimated: !complete,
      });
    } catch (error) {
      console.error('Usage was not counted:', error);
    }
  }

  private learnFrom(data: string): void {
    if (data === '[DONE]') return;
    let event: Fields;
    try {
      event = object(JSON.parse(data));
    } catch {
      return;
    }
    if (this.format === 'anthropic') this.readAnthropic(event);
    else this.readOpenAi(event);
  }

  private readAnthropic(event: Fields): void {
    switch (event['type']) {
      case 'message_start':
        this.began = true;
        this.learn(object(object(event['message'])['usage']));
        break;
      case 'content_block_delta': {
        const delta = object(event['delta']);
        this.wrote(delta['text'], delta['thinking'], delta['partial_json']);
        break;
      }
      case 'message_delta':
        // These counts are for the whole message, not for the last piece.
        this.learn(object(event['usage']));
        this.counted = count(object(event['usage'])['output_tokens']) !== null;
        this.finished = true;
        break;
    }
  }

  private learn(usage: Fields): void {
    for (const [name, field] of [['input', 'input_tokens'], ['output', 'output_tokens'], ['cacheRead', 'cache_read_input_tokens'], ['cacheWrite', 'cache_creation_input_tokens']] as const) {
      const value = count(usage[field]);
      if (value !== null) this.known[name] = value;
    }
  }

  private readOpenAi(event: Fields): void {
    for (const choice of list(event['choices'])) {
      this.began = true;
      const delta = object(choice['delta']);
      this.wrote(delta['content'], delta['reasoning_content'] ?? delta['reasoning'], ...list(delta['tool_calls']).map((call) => object(call['function'])['arguments']));
      if (typeof choice['finish_reason'] === 'string') this.finished = true;
    }
    const usage = object(event['usage']);
    const prompt = count(usage['prompt_tokens']);
    if (prompt === null) return;
    this.began = true;
    this.counted = true;
    // Here the prompt includes what came from the cache.
    const details = object(usage['prompt_tokens_details']);
    const cacheRead = count(details['cached_tokens']) ?? 0;
    const cacheWrite = count(details['cache_write_tokens']) ?? 0;
    Object.assign(this.known, { input: Math.max(0, prompt - cacheRead - cacheWrite), cacheRead, cacheWrite, output: count(usage['completion_tokens']) ?? 0 });
    const cost = count(usage['cost']);
    // With the person's own key at another service OpenRouter takes only a fee, and that service takes the rest.
    const elsewhere = usage['is_byok'] === true ? count(object(usage['cost_details'])['upstream_inference_cost']) ?? 0 : 0;
    this.charged = cost === null ? null : cost + elsewhere;
  }

  private wrote(...pieces: unknown[]): void {
    for (const piece of pieces) if (typeof piece === 'string') this.writtenBytes += Buffer.byteLength(piece);
  }
}
