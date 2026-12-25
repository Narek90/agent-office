import { useId, useState } from 'react';
import { levels, type ConnectionView, type ModelInfo } from '../shared/connections';
import { fill, type Language, type Texts } from '../shared/texts';

function dollars(value: number, language: Language): string {
  return new Intl.NumberFormat(language, {
    style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol', minimumFractionDigits: 2, maximumFractionDigits: value < 0.1 ? 4 : 2,
  }).format(value);
}

/** An unknown price is said in words: it must never look like zero. */
export function priceText({ price }: ModelInfo, texts: Texts, language: Language): string {
  const t = texts.models;
  if (!price) return t.unknown;
  if (price.input === 0 && price.output === 0 && !price.long) return t.freeLocal;
  const values = (rates: { input: number; output: number }) => ({ input: dollars(rates.input, language), output: dollars(rates.output, language) });
  return fill(t.price, values(price)) + (price.long ? `; ${fill(t.longer, values(price.long))}` : '');
}

export function Models({ connection, texts, language }: { connection: ConnectionView; texts: Texts; language: Language }) {
  const t = texts.models;
  const [search, setSearch] = useState('');
  const searchId = useId();
  const { models, suggested } = connection;
  const suggestions = levels.flatMap((level) => {
    const model = models.find(({ id }) => id === suggested[level]);
    return model ? [{ level, model }] : [];
  });
  const wanted = search.trim().toLowerCase();
  const found = models.filter(({ id, name }) => `${id} ${name}`.toLowerCase().includes(wanted));

  return (
    <>
      {suggestions.length > 0 && (
        <section>
          <h3>{t.suggested}</h3>
          <ul className="levels">
            {suggestions.map(({ level, model }) => (
              <li key={level}>
                <b>{t.levels[level].name}</b>
                <span>{t.levels[level].text}</span>
                <span className="level-model">{model.name}</span>
                <small>{priceText(model, texts, language)}</small>
              </li>
            ))}
          </ul>
        </section>
      )}
      {models.some(({ price }) => price && price.output > 0) && <p className="hint">{t.prices}</p>}
      <details>
        <summary>{fill(t.all, { count: String(models.length) })}</summary>
        {models.length > 8 && (
          <div className="field">
            <label htmlFor={searchId}>{t.search}</label>
            <input id={searchId} type="search" autoComplete="off" spellCheck={false} value={search} onChange={(event) => { setSearch(event.target.value); }} />
          </div>
        )}
        <ul className="models" tabIndex={0} aria-label={fill(t.all, { count: String(models.length) })}>
          {found.map((model) => <li key={model.id}><b>{model.name}</b><small>{priceText(model, texts, language)}</small></li>)}
          {found.length === 0 && <li>{t.none}</li>}
        </ul>
      </details>
    </>
  );
}
