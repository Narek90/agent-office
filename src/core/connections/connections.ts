import { randomBytes } from 'node:crypto';
import { copyFileSync, readFileSync } from 'node:fs';
import {
  MIN_CONTEXT, problems, services,
  type ConnectionResult, type ConnectionView, type ModelInfo, type NewConnection, type Problem, type Service,
} from '../../shared/connections';
import { writeJson } from '../files';
import { cleanAddress } from './address';
import { ConnectionProblem } from './http';
import { checkService, defaultAddresses, type CheckInput, type CheckResult } from './services';

/** Encryption of Windows. The core only knows that it exists, so it can be tested without Electron. */
export interface KeyVault {
  available(): Promise<boolean>;
  encrypt(key: string): Promise<string>;
  decrypt(encrypted: string): Promise<string>;
}

interface Saved extends Omit<ConnectionView, 'hasKey' | 'address'> {
  address: string;
  /** Encrypted, or null when the service works without a key. */
  key: string | null;
}

export interface ConnectionsOptions {
  file: string;
  vault: KeyVault;
  /** Tests put fake services here. */
  addresses?: Partial<Record<Service, string>>;
}

/** Services with models that the person has connected. The only place that sees real keys. */
export class Connections {
  private saved: Saved[];

  constructor(private readonly options: ConnectionsOptions) {
    this.saved = load(options.file);
  }

  list(): ConnectionView[] {
    return this.saved.map(({ key, address, ...rest }) => ({ ...rest, address: rest.service === 'other' ? address : null, hasKey: key !== null }));
  }

  /** Checks first and saves only what the service has accepted. */
  add(request: NewConnection): Promise<ConnectionResult> {
    return this.attempt(async () => {
      const { service } = request;
      const key = cleanKey(service, request.key);
      const input: CheckInput = {
        key, model: service === 'other' ? request.model.trim() || null : null,
        address: this.options.addresses?.[service] ?? (service === 'other' ? cleanAddress(request.address) : defaultAddresses[service]),
      };
      if (key !== null && !(await this.options.vault.available())) throw new ConnectionProblem('no-encryption');
      const result = await checkService(service, input);
      const encrypted = key === null ? null : await this.encrypt(key);
      // The same service again means a new key, not a second copy.
      const same = this.saved.find((item) => item.service === service && item.address === result.address);
      const connection: Saved = {
        id: same?.id ?? `${service}-${randomBytes(4).toString('hex')}`, service, key: encrypted,
        name: service === 'other' ? request.name.trim().slice(0, 60) || new URL(result.address).host : '',
        ...outcome(result),
      };
      this.save(same ? this.saved.map((item) => (item.id === same.id ? connection : item)) : [...this.saved, connection]);
      return connection.id;
    });
  }

  /** The old key stays until the service accepts the new one. */
  replaceKey(id: string, typed: string): Promise<ConnectionResult> {
    return this.attempt(async () => {
      const connection = this.find(id);
      const key = cleanKey(connection.service, typed);
      if (key === null) throw new ConnectionProblem('key-empty');
      if (!(await this.options.vault.available())) throw new ConnectionProblem('no-encryption');
      const result = await checkService(connection.service, { key, address: connection.address, model: onlyModel(connection) });
      const encrypted = await this.encrypt(key);
      this.change(id, { key: encrypted, ...outcome(result) });
      return id;
    });
  }

  /** Asks the service again: new models, new prices, or a problem to show. */
  check(id: string): Promise<ConnectionResult> {
    return this.attempt(async () => {
      const connection = this.find(id);
      try {
        const key = await this.readKey(id);
        this.change(id, outcome(await checkService(connection.service, { key, address: connection.address, model: onlyModel(connection) })));
      } catch (error) {
        const problem = problemOf(error);
        if (problem !== 'not-saved') this.change(id, { problem });
        throw error;
      }
      return id;
    });
  }

  remove(id: string): ConnectionResult {
    try {
      this.save(this.saved.filter((item) => item.id !== id));
      return { ok: true, id, connections: this.list() };
    } catch (error) {
      return { ok: false, problem: problemOf(error), connections: this.list() };
    }
  }

  /** The real key, only for the model proxy inside the main process. */
  async readKey(id: string): Promise<string | null> {
    const { key } = this.find(id);
    if (key === null) return null;
    try {
      return await this.options.vault.decrypt(key);
    } catch {
      // For example, the folder was copied from another computer or Windows user.
      throw new ConnectionProblem('key-unreadable');
    }
  }

  forProxy(): { id: string; format: 'anthropic' | 'openai'; baseUrl: string }[] {
    return this.saved.map(({ id, service, address }) => ({ id, format: formatOf(service), baseUrl: address }));
  }

  forEngine(urlFor: (id: string) => string): { id: string; format: 'anthropic' | 'openai'; proxyUrl: string; models: { id: string; contextTokens: number; outputTokens: number }[] }[] {
    return this.saved.map(({ id, service, models }) => ({
      id, format: formatOf(service), proxyUrl: urlFor(id),
      models: models.map((model) => {
        const known = model.contextTokens ?? MIN_CONTEXT;
        // A local model can do more, but gets as much as the person has set, and we ask for this much.
        const contextTokens = service === 'ollama' ? Math.min(known, MIN_CONTEXT) : known;
        return { id: model.id, contextTokens, outputTokens: Math.min(model.outputTokens ?? 8_000, Math.floor(contextTokens / 2)) };
      }),
    }));
  }

  private async attempt(run: () => Promise<string>): Promise<ConnectionResult> {
    try {
      return { ok: true, id: await run(), connections: this.list() };
    } catch (error) {
      return { ok: false, problem: problemOf(error), connections: this.list() };
    }
  }

  private async encrypt(key: string): Promise<string> {
    try {
      return await this.options.vault.encrypt(key);
    } catch {
      throw new ConnectionProblem('no-encryption');
    }
  }

  private find(id: string): Saved {
    const found = this.saved.find((item) => item.id === id);
    if (!found) throw new ConnectionProblem('unexpected');
    return found;
  }

  private change(id: string, changes: Partial<Saved>): void {
    this.save(this.saved.map((item) => (item.id === id ? { ...item, ...changes } : item)));
  }

  private save(next: Saved[]): void {
    try {
      writeJson(this.options.file, { version: 1, connections: next });
    } catch {
      throw new ConnectionProblem('not-saved');
    }
    this.saved = next;
  }
}

const formatOf = (service: Service): 'anthropic' | 'openai' => (service === 'anthropic' ? 'anthropic' : 'openai');
const problemOf = (error: unknown): Problem => (error instanceof ConnectionProblem ? error.problem : 'unexpected');
const outcome = (result: CheckResult): CheckResult & { checkedAt: string } => ({ ...result, checkedAt: new Date().toISOString() });
/** A service without a list was given one model by name; it is needed for the next check too. */
const onlyModel = ({ service, models }: Saved): string | null => (service === 'other' && models.length === 1 ? models[0]?.id ?? null : null);

function cleanKey(service: Service, typed: string): string | null {
  if (service === 'ollama') return null;
  const key = typed.trim();
  if (key === '') {
    if (service === 'other') return null;
    throw new ConnectionProblem('key-empty');
  }
  // Letters of another alphabet or spaces mean that something else was copied.
  if (!/^[\x21-\x7e]{1,1000}$/.test(key)) throw new ConnectionProblem('key-format');
  return key;
}

function load(file: string): Saved[] {
  let content: string;
  try {
    content = readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  try {
    const { connections } = JSON.parse(content) as { connections?: unknown };
    if (!Array.isArray(connections)) throw new Error('No connections in the file');
    return connections.map(readSaved);
  } catch {
    // The next change would overwrite the file, so a copy stays for repair.
    copyFileSync(file, `${file}.damaged`);
    return [];
  }
}

function readSaved(value: unknown): Saved {
  const item = value as Saved;
  const isRight = typeof item.id === 'string' && services.includes(item.service) && typeof item.name === 'string' && typeof item.address === 'string'
    && (item.key === null || typeof item.key === 'string') && (item.problem === null || problems.includes(item.problem))
    && typeof item.checkedAt === 'string' && typeof item.suggested === 'object'
    && Array.isArray(item.models) && item.models.every((model: ModelInfo) => typeof model.id === 'string' && typeof model.name === 'string');
  if (!isRight) throw new Error('A connection is damaged');
  return item;
}
