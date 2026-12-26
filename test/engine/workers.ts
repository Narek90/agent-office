import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect } from 'vitest';
import { Connections } from '../../src/core/connections/connections';
import { Office } from '../../src/core/office';
import { Store } from '../../src/core/store';
import { OpenCodeEngine } from '../../src/engines/opencode';
import { RestartPolicy } from '../../src/engines/restart-policy';
import { workerWords } from '../../src/main/worker-words';
import type { Mode, TaskView } from '../../src/shared/office';
import type { SpendingLimits } from '../../src/shared/spending';
import { texts } from '../../src/shared/texts';
import { FakeModel, type FakeRequest } from '../fake-models/fake-model';
import { program } from './office';

// The whole core with the real engine: only the model is fake.
export let root: string;
export let model: FakeModel;
export let engine: OpenCodeEngine;
export let store: Store;
export let office: Office;
/** Tasks at work at the same time, seen at every change. */
export let most: number;

export const timeout = 30_000;
export const view = (id: string): TaskView => {
  const found = office.view().tasks.find((task) => task.id === id);
  if (!found) throw new Error('No task');
  return found;
};
export const reach = (id: string, state: string) => expect.poll(() => `${view(id).state} ${view(id).reason ?? ''}`.trim(), { timeout }).toBe(state);
export const said = ({ body }: FakeRequest): string => JSON.stringify(body['messages']);

let limits: SpendingLimits;
export function open(spendingLimits: SpendingLimits = { dayMoney: null, taskTokens: null }): void {
  limits = spendingLimits;
  const data = join(root, 'данные');
  store = new Store(join(data, 'office.db'));
  office = new Office({
    store, limit: 3, copiesFolder: join(data, 'copies'), words: () => workerWords(texts.ru.worker),
    connections: new Connections({ file: join(root, 'connections.json'), vault: { available: () => Promise.resolve(true), encrypt: (x) => Promise.resolve(x), decrypt: (x) => Promise.resolve(x) } }),
    createEngine: (settings) => engine = new OpenCodeEngine({ ...settings, program, dataFolder: join(data, 'engine'), restartPolicy: new RestartPolicy([100, 100]) }),
    places: { home: homedir(), system: [], own: [data] },
    onNews: () => undefined, onMoney: () => undefined, spendingLimits: limits,
    onChange: () => { most = Math.max(most, office.view().tasks.filter(({ state }) => state === 'working' || state === 'waiting').length); },
  });
}
export const id = (result: { ok: boolean; id?: string }): string => {
  if (!result.ok || result.id === undefined) throw new Error(JSON.stringify(result));
  return result.id;
};
export const hire = (name: string, mode: Mode = 'ask', modelId = 'fake'): string =>
  id(office.saveWorker({ id: null, name, role: 'custom', instruction: 'Проверка.', connectionId: 'other-1', modelId, mode }));
export const project = (name: string): string => {
  mkdirSync(join(root, name));
  return id(office.addProject(join(root, name)));
};
export const allow = async (task: string): Promise<void> => {
  await reach(task, 'waiting');
  for (const question of view(task).questions) expect(await office.answer(task, question.id, 'once', '')).toBe(true);
};

beforeEach(async () => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), 'работники тест ')));
  model = new FakeModel('openai');
  await model.start();
  most = 0;
  writeFileSync(join(root, 'connections.json'), JSON.stringify({ connections: [{
    id: 'other-1', service: 'other', name: 'x', address: model.baseUrl, key: null, problem: null, checkedAt: '', suggested: {}, smallContext: null,
    // The engine gives patches instead of single edits to models with "gpt" in the name.
    models: ['fake', 'gpt-fake'].map((name) => ({ id: name, name, contextTokens: 100_000, outputTokens: 8_000, price: { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 } })),
  }] }));
  open();
});
afterEach(async () => {
  await office.close();
  await model.stop();
  await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
});
