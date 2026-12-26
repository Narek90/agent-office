export interface Tokens {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export interface Spent extends Tokens {
  /** US dollars, only for tokens with a known price. */
  cost: number;
  /** Some of the tokens have an unknown price: then the cost must not look complete. */
  unpriced: boolean;
  /** An answer was cut off or the service did not count, so a part is our estimate. */
  estimated: boolean;
}
export interface DaySpent extends Spent { day: string }

export interface SpendingLimits {
  /** US dollars; null means no limit. */
  dayMoney: number | null;
  /** Tokens of every kind that one task may use before it has to ask the person again. */
  taskTokens: number | null;
}
export const defaultLimits: SpendingLimits = { dayMoney: 3, taskTokens: 1_000_000 };
export const isDayMoney = (value: unknown): value is number => typeof value === 'number' && value >= 0.01 && value <= 100_000;
export const isTaskTokens = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1_000 && (value as number) <= 1_000_000_000;

/** From this part of a limit on, the person is warned. */
export const nearLimit = 0.8;
export type LimitState = 'fine' | 'near' | 'reached';
export function limitState(used: number, limit: number | null): LimitState {
  if (limit === null || used < clean(limit * nearLimit)) return 'fine';
  return used < limit ? 'near' : 'reached';
}

export const nothing: Spent = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, unpriced: false, estimated: false };
/** Sums of fractions get tails like 0.30000000000000004, and a limit must not depend on them. */
export const clean = (money: number): number => Math.round(money * 1e9) / 1e9;
export const plus = (a: Spent, b: Spent): Spent => ({
  input: a.input + b.input, output: a.output + b.output, cacheRead: a.cacheRead + b.cacheRead, cacheWrite: a.cacheWrite + b.cacheWrite,
  cost: clean(a.cost + b.cost), unpriced: a.unpriced || b.unpriced, estimated: a.estimated || b.estimated,
});
export const sum = (parts: readonly Spent[]): Spent => parts.reduce(plus, nothing);
export const tokensOf = ({ input, output, cacheRead, cacheWrite }: Tokens): number => input + output + cacheRead + cacheWrite;

/** The day on the clock of this computer, as 2026-12-26. */
export function dayOf(date: Date): string {
  const two = (value: number): string => String(value).padStart(2, '0');
  return `${String(date.getFullYear())}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}
export const onDay = (parts: readonly DaySpent[], day: string): Spent => sum(parts.filter((part) => part.day === day));
