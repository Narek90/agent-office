import { randomBytes, timingSafeEqual } from 'node:crypto';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import https from 'node:https';
import { pipeline } from 'node:stream';
import { SecretFilter } from './secret-filter';
import { UsageMeter, type MeasuredUsage } from './usage-meter';

export interface ModelConnection {
  id: string;
  format: 'anthropic' | 'openai';
  /** Address of the service including the version, for example https://api.anthropic.com/v1 */
  baseUrl: string;
}

/** Whether a request may go to the service, and who pays for it. */
export type Admission = { refuse: string } | { count: (usage: MeasuredUsage) => void };

export interface ModelProxyOptions {
  connections: readonly ModelConnection[];
  /** Returns the real key at the moment of a request, or null if there is none, as with Ollama. */
  readKey: (connectionId: string) => string | null | Promise<string | null>;
  /** Asked before every request, so nothing is paid for after a limit or without a task. The session is what the engine calls it. */
  admit: (request: { sessionId: string | null; connectionId: string }) => Admission;
}

/** The engine names the conversation here. The header is not passed on. */
const sessionHeader = 'x-session-affinity';

const endpoints = { anthropic: '/messages', openai: '/chat/completions' } as const;
const passedRequestHeaders = ['content-type', 'accept', 'anthropic-version', 'anthropic-beta'];
const passedResponseHeaders = ['content-type', 'retry-after', 'request-id', 'x-request-id'];
const local = new Set(['127.0.0.1', 'localhost', '[::1]']);

/**
 * Stands between the engine and the model service. The engine knows only the temporary password;
 * the real key is added here and removed from anything the service sends back.
 */
export class ModelProxy {
  /** New for every start of the program. */
  readonly password = randomBytes(32).toString('base64url');
  private readonly server = http.createServer((request, response) => { void this.handle(request, response); });
  private port = 0;
  /** Answers whose usage is still being read. */
  private readonly measured = new Set<Promise<void>>();

  constructor(private readonly options: ModelProxyOptions) {
    for (const { baseUrl } of options.connections) {
      const url = new URL(baseUrl);
      if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local.has(url.hostname))) {
        throw new Error('A model service on the internet must use https');
      }
      if (url.username || url.password || url.search || url.hash) throw new Error('The address must not contain a password or parameters');
    }
    // Long answers are normal; a half-sent request is not.
    this.server.requestTimeout = 60_000;
  }

  async start(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(0, '127.0.0.1', () => {
        this.server.off('error', reject);
        resolve();
      });
    });
    const address = this.server.address();
    if (!address || typeof address === 'string') throw new Error('The model proxy has no port');
    this.port = address.port;
  }

  /** Cut-off answers cost money too, so it ends only when all of them are counted. */
  async stop(): Promise<void> {
    if (!this.server.listening) return;
    await new Promise<void>((resolve) => {
      this.server.close(() => { resolve(); });
      this.server.closeAllConnections();
    });
    await Promise.all(this.measured);
  }

  urlFor(connectionId: string): string {
    if (!this.port) throw new Error('The model proxy is not started');
    return `http://127.0.0.1:${String(this.port)}/${encodeURIComponent(connectionId)}`;
  }

  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (!this.isAllowed(request)) {
      refuse(response, 401, 'Wrong password');
      return;
    }
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    const connection = this.options.connections.find(({ id, format }) => url.pathname === `/${encodeURIComponent(id)}${endpoints[format]}`);
    if (!connection || request.method !== 'POST') {
      refuse(response, 404, 'Unknown address');
      return;
    }
    let key: string | null;
    try {
      key = await this.options.readKey(connection.id);
    } catch {
      // The reason could mention the key, so it is not passed on.
      refuse(response, 500, 'The key could not be read');
      return;
    }
    if (response.destroyed) return;
    const session = request.headers[sessionHeader];
    const admission = this.options.admit({ sessionId: typeof session === 'string' ? session : null, connectionId: connection.id });
    if ('refuse' in admission) {
      // Not a status that the engine would try again.
      refuse(response, 400, admission.refuse);
      return;
    }
    this.forward(connection, key, url.search, admission.count, request, response);
  }

  private forward(connection: ModelConnection, key: string | null, search: string, count: (usage: MeasuredUsage) => void, request: IncomingMessage, response: ServerResponse): void {
    const target = new URL(connection.baseUrl.replace(/\/+$/, '') + endpoints[connection.format] + search);
    // Without compression the key can be found in the answer.
    const headers: Record<string, string> = { 'accept-encoding': 'identity' };
    for (const name of passedRequestHeaders) {
      const value = request.headers[name];
      if (typeof value === 'string') headers[name] = value;
    }
    if (request.headers['content-length']) headers['content-length'] = request.headers['content-length'];
    if (key && connection.format === 'anthropic') headers['x-api-key'] = key;
    if (key && connection.format === 'openai') headers['authorization'] = `Bearer ${key}`;

    const upstream = (target.protocol === 'https:' ? https : http).request(target, { method: 'POST', headers }, (answer) => {
      const status = answer.statusCode ?? 502;
      const encoding = answer.headers['content-encoding'];
      if ((status >= 300 && status < 400) || (encoding && encoding !== 'identity')) {
        answer.destroy();
        refuse(response, 502, 'The model service sent an unexpected answer');
        return;
      }
      const passed: Record<string, string> = {};
      for (const name of passedResponseHeaders) {
        const value = answer.headers[name];
        if (typeof value === 'string') passed[name] = key ? value.replaceAll(key, '***') : value;
      }
      response.writeHead(status, passed);
      response.flushHeaders();
      const filter = new SecretFilter(key ?? '');
      if (status >= 400) pipeline(answer, filter, response, () => undefined);
      else {
        const meter = new UsageMeter(connection.format, Number(request.headers['content-length'] ?? 0), count);
        const closed = new Promise<void>((resolve) => { meter.once('close', resolve); });
        this.measured.add(closed);
        void closed.then(() => { this.measured.delete(closed); });
        pipeline(answer, meter, filter, response, () => undefined);
      }
    });
    upstream.on('error', () => {
      if (response.headersSent) response.destroy();
      else refuse(response, 502, 'The model service is not reachable');
    });
    // The task was stopped: do not pay for the rest of the answer.
    response.on('close', () => { if (!response.writableFinished) upstream.destroy(); });
    request.on('error', () => { upstream.destroy(); });
    request.pipe(upstream);
  }

  private isAllowed(request: IncomingMessage): boolean {
    const header = request.headers['x-api-key'] ?? request.headers.authorization?.replace(/^Bearer /i, '');
    if (typeof header !== 'string') return false;
    const given = Buffer.from(header);
    const expected = Buffer.from(this.password);
    return given.length === expected.length && timingSafeEqual(given, expected);
  }
}

/** Both formats keep the text in error.message. */
function refuse(response: ServerResponse, status: number, message: string): void {
  response.writeHead(status, { 'content-type': 'application/json', connection: 'close' });
  response.end(JSON.stringify({ type: 'error', error: { type: 'proxy_error', message } }));
}
