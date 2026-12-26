import type { Price } from '../../shared/connections';
import { clean, type Tokens } from '../../shared/spending';

/** Dollars for one request, or null when the price is unknown. A long prompt makes the whole request more expensive. */
export function costOf(tokens: Tokens, price: Price | null): number | null {
  if (!price) return null;
  const prompt = tokens.input + tokens.cacheRead + tokens.cacheWrite;
  const rates = price.long && prompt > price.long.above ? price.long : price;
  return clean((tokens.input * rates.input + tokens.output * rates.output + tokens.cacheRead * rates.cacheRead + tokens.cacheWrite * rates.cacheWrite) / 1_000_000);
}

/** For example a model on this computer. An unknown price is not free. */
export const isFree = (price: Price | null): boolean =>
  price !== null && [price, price.long ?? price].every((rates) => rates.input + rates.output + rates.cacheRead + rates.cacheWrite === 0);
