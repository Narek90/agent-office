import { MIN_CONTEXT, type Level, type ModelInfo, type Price, type Problem, type Rates, type Service } from '../../shared/connections';
import { anthropicPrice } from './anthropic-prices';
import { ask, ConnectionProblem, type Answer } from './http';

export interface CheckInput { key: string | null; address: string; model: string | null }

export interface CheckResult {
  /** The address that worked; it may differ from what was typed. */
  address: string;
  models: ModelInfo[];
  suggested: Partial<Record<Level, string>>;
  /** The connection is right, but work cannot start yet. */
  problem: Problem | null;
  smallContext: number | null;
}

export const defaultAddresses: Record<Exclude<Service, 'other'>, string> = {
  anthropic: 'https://api.anthropic.com/v1',
  openrouter: 'https://openrouter.ai/api/v1',
  ollama: 'http://127.0.0.1:11434/v1',
};

const checks: Record<Service, (input: CheckInput) => Promise<CheckResult>> = {
  anthropic: checkAnthropic, openrouter: checkOpenRouter, ollama: checkOllama, other: checkOther,
};

/** Asks the service itself whether the key works and which models there are. Throws ConnectionProblem. */
export function checkService(service: Service, input: CheckInput): Promise<CheckResult> {
  return checks[service](input);
}

async function checkAnthropic({ key, address }: CheckInput): Promise<CheckResult> {
  const headers = { 'x-api-key': key ?? '', 'anthropic-version': '2023-06-01' };
  const list = await ask(`${address}/models?limit=1000`, { headers });
  if (list.status === 400 && isMoneyProblem(list)) throw new ConnectionProblem('no-money');
  accept(list);
  const found = items(list.body, 'data').filter((model) => model['lifecycle'] !== 'retired');
  const models = found.flatMap((model): ModelInfo[] => {
    const id = text(model['id']);
    return id ? [{
      id, name: text(model['display_name']) ?? id, price: anthropicPrice(id),
      contextTokens: count(model['max_input_tokens']), outputTokens: count(model['max_tokens']),
    }] : [];
  });
  if (models.length === 0) throw new ConnectionProblem('no-models');

  // The newest models come first. The service itself names the family of each one.
  const newest = (line: string): string | undefined =>
    text(found.find((model) => model['line'] === line && (model['lifecycle'] ?? 'active') === 'active')?.['id']) ?? undefined;
  const suggested = pick({ economy: newest('haiku'), regular: newest('sonnet'), strong: newest('opus') });

  // The list is free and says nothing about money, so the cheapest model gets one word.
  const cheapest = suggested.economy ?? models.filter((model) => model.price).sort((a, b) => (a.price?.input ?? 0) - (b.price?.input ?? 0))[0]?.id;
  const trial = cheapest === undefined ? null : await tryModel(`${address}/messages`, headers, cheapest);
  return { address, models, suggested, problem: trial && isMoneyProblem(trial) ? 'no-money' : null, smallContext: null };
}

async function checkOpenRouter({ key, address }: CheckInput): Promise<CheckResult> {
  const headers = { authorization: `Bearer ${key ?? ''}` };
  // The list of models is public, so only this request shows whether the key is right.
  const [about, list, credits] = await Promise.all([
    ask(`${address}/key`, { headers }),
    ask(`${address}/models?supported_parameters=tools`, { headers }),
    ask(`${address}/credits`, { headers }).catch(() => null),
  ]);
  accept(about);
  accept(list);
  const now = Date.now();
  const found = items(list.body, 'data').filter((model) => isWorkModel(model, now));
  const models = found.map((model): ModelInfo => {
    const id = text(model['id']) ?? '';
    const provider = record(model['top_provider']);
    return {
      id, name: text(model['name']) ?? id, price: openRouterPrice(model['pricing']),
      contextTokens: count(model['context_length']), outputTokens: count(provider['max_completion_tokens']),
    };
  });
  if (models.length === 0) throw new ConnectionProblem('no-models');

  const newest = (family: RegExp): string | undefined =>
    found.filter((model) => family.test(text(model['id']) ?? '')).sort((a, b) => Number(b['created']) - Number(a['created'])).map((model) => text(model['id']))[0] ?? undefined;
  const suggested = pick({
    economy: newest(/^anthropic\/claude-haiku-[\d.]+$/), regular: newest(/^anthropic\/claude-sonnet-[\d.]+$/), strong: newest(/^anthropic\/claude-opus-[\d.]+$/),
  });

  const left = record(record(about.body)['data'])['limit_remaining'];
  const { total_credits: bought, total_usage: used } = record(record(credits?.body)['data']);
  // Not every key may see the balance; then only the limit of the key is known.
  const empty = (typeof left === 'number' && left <= 0) || (typeof bought === 'number' && typeof used === 'number' && bought - used <= 0);
  return { address, models, suggested, problem: empty ? 'no-money' : null, smallContext: null };
}

function isWorkModel(model: Fields, now: number): boolean {
  const id = text(model['id']);
  const list = (value: unknown): unknown[] => (Array.isArray(value) ? value as unknown[] : []);
  const ends = text(model['expiration_date']);
  return id !== null && !id.endsWith(':batch')
    && list(model['supported_parameters']).includes('tools')
    && list(record(model['architecture'])['output_modalities']).join() === 'text'
    && (!Array.isArray(model['endpoints']) || model['endpoints'].includes('/api/v1/chat/completions'))
    && (ends === null || !(Date.parse(ends) < now));
}

/** Prices arrive as dollars for one token. When they depend on the hour, the highest one is taken. */
function openRouterPrice(value: unknown): Price | null {
  const pricing = record(value);
  const overrides = Array.isArray(pricing['overrides']) ? pricing['overrides'].map(record) : [];
  const base = highest([pricing, ...overrides.filter((entry) => entry['min_prompt_tokens'] === undefined)]);
  if (!base) return null;
  const longer = overrides.filter((entry) => count(entry['min_prompt_tokens']) !== null)
    .sort((a, b) => Number(a['min_prompt_tokens']) - Number(b['min_prompt_tokens']));
  const long = highest(longer);
  return long ? { ...base, long: { above: Number(longer[0]?.['min_prompt_tokens']), ...long } } : base;
}

function highest(entries: Fields[]): Rates | null {
  const known = entries.flatMap((entry): Rates[] => {
    const input = perMillion(entry['prompt']);
    const output = perMillion(entry['completion']);
    if (input === null || output === null) return [];
    // Without a separate price the cache costs the same as ordinary text.
    return [{ input, output, cacheRead: perMillion(entry['input_cache_read']) ?? input, cacheWrite: perMillion(entry['input_cache_write']) ?? input }];
  });
  if (known.length === 0) return null;
  const top = (name: keyof Rates): number => Math.max(...known.map((rates) => rates[name]));
  return { input: top('input'), output: top('output'), cacheRead: top('cacheRead'), cacheWrite: top('cacheWrite') };
}

function perMillion(value: unknown): number | null {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const dollars = value === '' ? Number.NaN : Number(value);
  // A negative number means "it depends". Rounding hides the noise of binary fractions.
  return Number.isFinite(dollars) && dollars >= 0 ? Number((dollars * 1_000_000).toPrecision(10)) : null;
}

async function checkOllama({ address }: CheckInput): Promise<CheckResult> {
  const root = address.replace(/\/v1$/, '');
  const off = (error: unknown): never => { throw error instanceof ConnectionProblem ? new ConnectionProblem('ollama-off') : error; };
  const tags = await ask(`${root}/api/tags`, { timeout: 5_000 }).catch(off);
  if (tags.status !== 200 || !Array.isArray(record(tags.body)['models'])) throw new ConnectionProblem('ollama-off');
  const names = items(tags.body, 'models').flatMap((model) => {
    const id = text(model['model']) ?? text(model['name']);
    return id ? [{ id, remote: text(model['remote_host']) !== null }] : [];
  });
  const models = (await Promise.all(names.map(async ({ id, remote }): Promise<ModelInfo[]> => {
    const about = record((await ask(`${root}/api/show`, { json: { model: id }, timeout: 10_000 }).catch(off)).body);
    // Without tools a model can only talk, not work with files.
    if (!Array.isArray(about['capabilities']) || !about['capabilities'].includes('tools')) return [];
    const own = Object.entries(record(about['model_info'])).find(([name]) => name.endsWith('.context_length'));
    return [{
      id, name: id, contextTokens: count(own?.[1]), outputTokens: null,
      // A model on this computer is free. One in the Ollama cloud has a price that Ollama does not tell.
      price: remote ? null : { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    }];
  }))).flat();
  if (models.length === 0) throw new ConnectionProblem('ollama-empty');

  // The setting itself cannot be asked for, but a loaded model shows what it really got.
  const loaded = await ask(`${root}/api/ps`, { timeout: 5_000 }).catch(() => null);
  const contexts = items(loaded?.body, 'models').flatMap((model) => count(model['context_length']) ?? []);
  const smallest = contexts.length > 0 ? Math.min(...contexts) : null;
  return { address, models, suggested: {}, problem: null, smallContext: smallest !== null && smallest < MIN_CONTEXT ? smallest : null };
}

async function checkOther({ key, address, model }: CheckInput): Promise<CheckResult> {
  const headers: Record<string, string> = key ? { authorization: `Bearer ${key}` } : {};
  let base = address;
  let list = await ask(`${base}/models`, { headers });
  if (!hasModels(list) && list.status !== 401 && new URL(address).pathname === '/') {
    // People often copy the address without the version at the end.
    const second = await ask(`${address}/v1/models`, { headers });
    if (hasModels(second) || second.status === 401 || second.status === 403) {
      base = `${address}/v1`;
      list = second;
    }
  }
  if (isMoneyProblem(list)) throw new ConnectionProblem('no-money');
  if (!hasModels(list) && [404, 405, 200, 501].includes(list.status)) {
    if (!model) throw new ConnectionProblem('model-needed');
  } else {
    accept(list);
  }

  const ids = model ? [model] : items(list.body, 'data').flatMap((entry) => text(entry['id']) ?? []);
  const models = ids.map((id): ModelInfo => ({ id, name: id, contextTokens: null, outputTokens: null, price: null }));
  if (models.length === 0) throw new ConnectionProblem('no-models');

  // Many services show the list to anybody, so the key is proved with one word to a model.
  const talking = models.find(({ id }) => !/embed|whisper|tts|audio|image|dall|moderation|rerank|transcri|realtime/i.test(id)) ?? models[0];
  const trial = await tryModel(`${base}/chat/completions`, headers, talking?.id ?? '');
  if (trial) {
    if (isMoneyProblem(trial)) return { address: base, models, suggested: {}, problem: 'no-money', smallContext: null };
    if (trial.status === 401) throw new ConnectionProblem('key-refused');
    if (model && !hasModels(list) && trial.status === 404) throw new ConnectionProblem('address-wrong');
    if (model && (trial.status === 404 || trial.status === 400) && /model/i.test(JSON.stringify(trial.body))) throw new ConnectionProblem('model-wrong');
  }
  return { address: base, models, suggested: {}, problem: null, smallContext: null };
}

const hasModels = ({ status, body }: Answer): boolean => status === 200 && Array.isArray(record(body)['data']);

/** One short word. The key is already known to be right or not, so a failure here is only a hint. */
function tryModel(url: string, headers: Record<string, string>, model: string): Promise<Answer | null> {
  return ask(url, { headers, json: { model, max_tokens: 1, messages: [{ role: 'user', content: 'Hi' }] }, timeout: 30_000 }).catch(() => null);
}

function accept({ status, body }: Answer): void {
  if (status === 200 && typeof body === 'object' && body !== null) return;
  throw new ConnectionProblem(problemFor({ status, body }));
}

function problemFor(answer: Answer): Problem {
  const { status } = answer;
  if (isMoneyProblem(answer)) return 'no-money';
  if (status === 401) return 'key-refused';
  if (status === 403) return 'key-forbidden';
  if (status === 429) return 'busy';
  if (status >= 500) return 'service-down';
  if (status === 404 || (status >= 300 && status < 400)) return 'address-wrong';
  return 'unexpected';
}

/** Each service says it in its own way: a status, a code, or only words. */
function isMoneyProblem({ status, body }: Answer): boolean {
  if (status === 402) return true;
  const error = record(record(body)['error']);
  const code = text(error['code']) ?? text(error['type']) ?? '';
  const detail = text(record(error['details'])['error_code']) ?? '';
  if (status === 429) return code === 'insufficient_quota' || error['type'] === 'insufficient_quota' || detail === 'enforced_spend_limit_reached';
  if (status === 403) return /_(budget|key_limit)$/.test(text(record(error['metadata'])['limit_source']) ?? '');
  return status === 400 && /credit balance|billing|usage limit|spend(ing)? limit/i.test(text(error['message']) ?? '');
}

type Fields = Record<string, unknown>;
const record = (value: unknown): Fields => (typeof value === 'object' && value !== null ? value as Fields : {});
const items = (body: unknown, name: string): Fields[] => {
  const list = record(body)[name];
  return Array.isArray(list) ? list.map(record) : [];
};
const text = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);
const count = (value: unknown): number | null => (typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null);
const pick = (values: Record<Level, string | undefined>): Partial<Record<Level, string>> =>
  Object.fromEntries(Object.entries(values).filter(([, id]) => id !== undefined));
