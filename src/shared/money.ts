import { tokensOf, type Spent } from './spending';
import { fill, type Language, type Texts } from './texts';

export function dollars(value: number, language: Language): string {
  return new Intl.NumberFormat(language, { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}
export const whole = (value: number, language: Language): string => new Intl.NumberFormat(language).format(value);

/** An unknown price is said in words: it must never look like zero. The same with sums that are too small to see. */
export function spentWords(spent: Spent, texts: Texts, language: Language): string {
  const t = texts.spending;
  if (spent.unpriced && spent.cost === 0) return t.unknown;
  const small = spent.cost > 0 && spent.cost < 0.01;
  const money = small ? fill(t.less, { money: dollars(0.01, language) }) : dollars(spent.cost, language);
  const words = spent.estimated && !small && tokensOf(spent) > 0 ? fill(t.about, { money }) : money;
  return spent.unpriced ? fill(t.partly, { money: words }) : words;
}

/** What a person types: "3,5", "3.50" or "$3". Null when it is not a sum. */
export function readDollars(typed: string): number | null {
  const text = typed.replace(/[\s$]/g, '').replace(',', '.');
  return /^\d{1,6}(\.\d{1,2})?$/.test(text) ? Number(text) : null;
}
/** "200000", "200 000" or "200,000". */
export function readWhole(typed: string): number | null {
  const text = typed.trim();
  return /^(\d+|\d{1,3}([\s,.]\d{3})+)$/.test(text) ? Number(text.replace(/\D/g, '')) : null;
}
