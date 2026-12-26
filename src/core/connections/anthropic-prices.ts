import type { Price } from '../../shared/connections';

/** Source: https://platform.claude.com/docs/en/about-claude/pricing (cache writes for 5 minutes). */
export const pricesCheckedOn = '2026-12-26';

const rates = (input: number, output: number, cacheRead: number, cacheWrite: number): Price => ({ input, output, cacheRead, cacheWrite });

const prices: Record<string, Price> = {
  'claude-fable-5-2': rates(8, 40, 0.2, 10),
  'claude-mythos-5-2': rates(8, 40, 0.2, 10),
  'claude-fable-5-1': rates(10, 50, 0.25, 12.5),
  'claude-mythos-5-1': rates(10, 50, 0.25, 12.5),
  'claude-fable-5': rates(10, 50, 1, 12.5),
  'claude-mythos-5': rates(10, 50, 1, 12.5),
  'claude-opus-5-6': rates(4, 20, 0.2, 5),
  'claude-opus-5-5': rates(4, 20, 0.2, 5),
  'claude-opus-5': rates(5, 25, 0.5, 6.25),
  'claude-opus-4-8': rates(5, 25, 0.5, 6.25),
  'claude-opus-4-7': rates(5, 25, 0.5, 6.25),
  'claude-opus-4-6': rates(5, 25, 0.5, 6.25),
  'claude-opus-4-5': rates(5, 25, 0.5, 6.25),
  'claude-sonnet-5-6': rates(2, 10, 0.1, 2.5),
  'claude-sonnet-5-5': rates(2, 10, 0.1, 2.5),
  'claude-sonnet-5': rates(2, 10, 0.2, 2.5),
  'claude-sonnet-4-6': rates(3, 15, 0.3, 3.75),
  'claude-haiku-5-5': { ...rates(0.1, 0.5, 0.01, 0.125), long: { above: 100_000, ...rates(0.5, 2.5, 0.05, 0.625) } },
  'claude-haiku-4-5': rates(1, 5, 0.1, 1.25),
};

/** Older models have a date at the end of the name. A model that is not in the table has no known price. */
export function anthropicPrice(modelId: string): Price | null {
  const name = modelId.replace(/-\d{8}$/, '');
  return Object.hasOwn(prices, name) ? prices[name] ?? null : null;
}
