export const services = ['anthropic', 'openrouter', 'ollama', 'other'] as const;
export type Service = (typeof services)[number];

/** US dollars for a million tokens. */
export interface Rates {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export interface Price extends Rates {
  /** Some models cost more when the whole prompt is longer than this. */
  long?: Rates & { above: number };
}

export interface ModelInfo {
  id: string;
  name: string;
  /** Null means that the service does not tell. */
  contextTokens: number | null;
  outputTokens: number | null;
  /** Null means unknown, never free. */
  price: Price | null;
}

export type Level = 'economy' | 'regular' | 'strong';
export const levels: readonly Level[] = ['economy', 'regular', 'strong'];

/** What went wrong, in terms of what the person can do about it. */
export const problems = [
  'key-empty', 'key-format', 'key-refused', 'key-forbidden', 'no-money', 'no-internet', 'ollama-off', 'ollama-empty',
  'address-format', 'address-insecure', 'address-wrong', 'certificate', 'model-needed', 'model-wrong', 'no-models',
  'busy', 'service-down', 'no-encryption', 'key-unreadable', 'not-saved', 'unexpected',
] as const;
export type Problem = (typeof problems)[number];

export interface ConnectionView {
  id: string;
  service: Service;
  /** A name chosen by the person, only for "other" services. */
  name: string;
  address: string | null;
  hasKey: boolean;
  /** Null when everything worked at the last check. */
  problem: Problem | null;
  /** When the service last answered properly. */
  checkedAt: string;
  models: ModelInfo[];
  suggested: Partial<Record<Level, string>>;
  /** Ollama only: the real context of a loaded model when it is too small for work. */
  smallContext: number | null;
}

export interface NewConnection {
  service: Service;
  key: string;
  name: string;
  address: string;
  /** For services that do not give a list of models. */
  model: string;
}

export type ConnectionResult =
  | { ok: true; id: string; connections: ConnectionView[] }
  | { ok: false; problem: Problem; connections: ConnectionView[] };

/** Workers read long files, so a smaller context makes them forget the task. */
export const MIN_CONTEXT = 64_000;

/** The only pages the program opens in the browser. */
export const pages = {
  'anthropic-key': 'https://platform.claude.com/settings/keys',
  'anthropic-money': 'https://platform.claude.com/settings/billing',
  'anthropic-limits': 'https://platform.claude.com/spending/spend-limits',
  'openrouter-key': 'https://openrouter.ai/settings/keys',
  'openrouter-money': 'https://openrouter.ai/settings/credits',
  'ollama-download': 'https://ollama.com/download',
  'ollama-models': 'https://ollama.com/search?c=tools',
} as const;
export type PageName = keyof typeof pages;

export function isPageName(value: unknown): value is PageName {
  return typeof value === 'string' && Object.hasOwn(pages, value);
}
