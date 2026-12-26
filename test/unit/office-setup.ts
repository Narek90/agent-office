import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, vi } from 'vitest';
import { Connections } from '../../src/core/connections/connections';
import { Office } from '../../src/core/office';
import { Store } from '../../src/core/store';
import { workerWords } from '../../src/main/worker-words';
import type { OfficeResult, TaskView, WorkerDraft } from '../../src/shared/office';
import type { Price } from '../../src/shared/connections';
import type { SpendingLimits } from '../../src/shared/spending';
import { texts } from '../../src/shared/texts';
import { FakeEngine } from './fake-engine';

// The office with an engine without a process, and everything in a temporary folder.
export let root: string;
export let data: string;
export let engines: FakeEngine[];
let prepare: (engine: FakeEngine) => void;
/** What happens to each new engine before it starts. */
export const onNewEngine = (next: typeof prepare): void => { prepare = next; };
export let store: Store;
export let connections: Connections;
export let office: Office;
/** What the person would be told while they are away. */
export let news: string[][];

const words = workerWords(texts.ru);
/** Models without a price here have an unknown one. */
export const prices: Record<string, Price> = {
  paid: { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 }, local: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
};
/** The address of the model service, for tests that really ask it. */
let address: string;
export const serveAt = (next: string): void => { address = next; };
export const saveConnections = (...models: string[]): void => {
  const model = (id: string) => ({ id, name: id, contextTokens: 100_000, outputTokens: 8_000, price: prices[id] ?? null });
  writeFileSync(join(data, 'connections.json'), JSON.stringify({ connections: [{
    id: 'c', service: 'other', name: 'x', address, key: null, problem: null, checkedAt: '', suggested: {}, smallContext: null, models: models.map(model),
  }] }));
  connections = new Connections({ file: join(data, 'connections.json'), vault: { available: () => Promise.resolve(false), encrypt: (x) => Promise.resolve(x), decrypt: (x) => Promise.resolve(x) } });
};
/** Messages about the limit of the day. */
export let money: unknown[][];
export const open = (limit = 3, limits: SpendingLimits = { dayMoney: null, taskTokens: null }): void => {
  store = new Store(join(data, 'office.db'));
  office = new Office({
    store, connections, limit, copiesFolder: join(data, 'copies'), words: () => words, onChange: () => undefined, onNews: (kind, about) => { news.push([kind, about.worker, about.title]); },
    spendingLimits: limits, onMoney: (...about) => { money.push(about); },
    places: { home: homedir(), system: [process.env['SystemRoot'] ?? 'C:\\Windows'], own: [data] },
    createEngine: () => { const engine = new FakeEngine(); prepare(engine); engines.push(engine); return engine; },
  });
};

beforeEach(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), 'офис тест ')));
  data = join(root, 'данные');
  mkdirSync(data);
  engines = [];
  news = [];
  money = [];
  prepare = () => undefined;
  address = 'http://127.0.0.1:9/v1';
  saveConnections('m', 'm2');
  open();
});
afterEach(async () => {
  await office.close();
  await rm(root, { recursive: true, force: true, maxRetries: 5 });
  vi.restoreAllMocks();
});

export const ok = (result: OfficeResult): string => {
  if (!result.ok) throw new Error(result.problem);
  return result.id;
};
export const draft = (changes: Partial<WorkerDraft> = {}): WorkerDraft =>
  ({ id: null, name: 'Вера', role: 'programmer', instruction: 'Ты программист.', connectionId: 'c', modelId: 'm', mode: 'ask', ...changes });
export const hire = (changes: Partial<WorkerDraft> = {}): string => ok(office.saveWorker(draft(changes)));
export const folder = (name: string): string => {
  const path = join(root, name);
  mkdirSync(path, { recursive: true });
  return ok(office.addProject(path));
};
export const task = (id: string): TaskView => {
  const found = office.view().tasks.find((item) => item.id === id);
  if (!found) throw new Error('No task');
  return found;
};
export const give = (workerId: string, projectId: string, text = 'Сделай'): string => ok(office.giveTask({ workerId, projectIds: [projectId], text }));
export const engine = (): FakeEngine => {
  const last = engines.at(-1);
  if (!last) throw new Error('No engine');
  return last;
};
/** Waits until this is so. The usual second is too short for a slow computer. */
export const soon = <Result>(check: () => Result) => vi.waitFor(check, { timeout: 15_000 });
export const state = (id: string, wanted: string) => soon(() => { expect(task(id).state).toBe(wanted); });
/** The session in which a task with this text works. */
export const session = (text: string): string => {
  const found = engine().sent.findLast((message) => message.text === text);
  if (!found) throw new Error('Not sent');
  return found.sessionId;
};
export const quiet = () => vi.spyOn(console, 'error').mockImplementation(() => undefined);
