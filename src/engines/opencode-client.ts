import http from 'node:http';
import { SseReader } from './sse';

export class EngineRequestError extends Error {
  constructor(readonly statusCode: number, message: string) {
    super(message);
  }
}

/** Requests to the engine. Each one uses its own connection: reused ones lose requests in OpenCode. */
export class OpenCodeClient {
  private readonly authorization: string;

  constructor(private readonly port: number, username: string, password: string) {
    this.authorization = `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;
  }

  request(method: 'GET' | 'POST', path: string, body?: unknown, timeout = 15_000): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const payload = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
      const request = http.request({
        host: '127.0.0.1', port: this.port, method, path, agent: false,
        headers: {
          authorization: this.authorization,
          ...(payload ? { 'content-type': 'application/json', 'content-length': payload.length } : {}),
        },
      }, (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('error', reject);
        response.on('end', () => {
          const answer = Buffer.concat(chunks).toString('utf8');
          const status = response.statusCode ?? 0;
          if (status < 200 || status >= 300) {
            reject(new EngineRequestError(status, `The engine answered ${String(status)}: ${answer.slice(0, 300)}`));
            return;
          }
          try {
            resolve(answer === '' ? null : JSON.parse(answer));
          } catch {
            reject(new Error('The engine sent an unreadable answer'));
          }
        });
      });
      const timer = setTimeout(() => { request.destroy(new Error('The engine did not answer in time')); }, timeout);
      request.on('close', () => { clearTimeout(timer); });
      request.on('error', reject);
      request.end(payload);
    });
  }

  /** Listens to all events. onClose is called once, also when nothing arrives for too long. */
  listen(onOpen: () => void, onData: (data: string) => void, onClose: () => void, silence = 40_000): () => void {
    const reader = new SseReader(onData);
    const request = http.request({
      host: '127.0.0.1', port: this.port, path: '/global/event', agent: false,
      headers: { authorization: this.authorization, accept: 'text/event-stream' },
    }, (response) => {
      if (response.statusCode !== 200) {
        request.destroy();
        return;
      }
      onOpen();
      response.on('data', (chunk: Buffer) => { reader.push(chunk); });
      response.on('end', () => { request.destroy(); });
      response.on('error', () => { request.destroy(); });
    });
    request.setTimeout(silence, () => { request.destroy(); });
    request.on('error', () => { request.destroy(); });
    request.once('close', onClose);
    request.end();
    return () => { request.destroy(); };
  }
}
