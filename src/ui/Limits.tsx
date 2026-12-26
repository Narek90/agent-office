import { useState } from 'react';
import type { ConnectionView } from '../shared/connections';
import { dollars, readDollars, readWhole, whole } from '../shared/money';
import { MAX_LIMIT, type OfficeView } from '../shared/office';
import { isDayMoney, isTaskTokens, nearLimit, type SpendingLimits } from '../shared/spending';
import { fill, type Language, type Texts } from '../shared/texts';
import { ServiceLimit } from './Money';

interface LimitsProps { office: OfficeView; connections: ConnectionView[]; texts: Texts; language: Language }

export function Limits({ office, connections, texts, language }: LimitsProps) {
  const t = texts.settings;
  const [failed, setFailed] = useState(false);
  const { spendingLimits } = office;
  const { dayMoney, taskTokens } = spendingLimits;
  const done = (request: Promise<void>): void => { request.then(() => { setFailed(false); }, () => { setFailed(true); }); };
  const change = (changes: Partial<SpendingLimits>): void => { done(window.office.setSpendingLimits({ ...spendingLimits, ...changes })); };
  const unpriced = office.workers.filter(({ fired, connectionId, modelId }) => {
    const model = connections.find(({ id }) => id === connectionId)?.models.find(({ id }) => id === modelId);
    return !fired && model?.price === null;
  });

  return (
    <div className="card">
      <div className="limits">
        <LimitField key={`money ${String(dayMoney)} ${language}`} id="day-money" label={t.dayMoney} unit="$" wrongText={t.dayMoneyWrong}
          value={dayMoney === null ? '' : dollars(dayMoney, language).replace(/[\s$]/g, '')}
          hint={dayMoney === null ? t.noLimitHint : fill(t.dayMoneyHint, { near: dollars(dayMoney * nearLimit, language), limit: dollars(dayMoney, language) })}
          read={(typed) => { const value = readDollars(typed); return isDayMoney(value) ? value : null; }}
          onChange={(value) => { change({ dayMoney: value }); }} />
        <LimitField key={`tokens ${String(taskTokens)} ${language}`} id="task-tokens" label={t.taskTokens} unit={t.tokens} wrongText={t.taskTokensWrong}
          value={taskTokens === null ? '' : whole(taskTokens, language)} hint={taskTokens === null ? t.noLimitHint : t.taskTokensHint}
          read={(typed) => { const value = readWhole(typed); return isTaskTokens(value) ? value : null; }}
          onChange={(value) => { change({ taskTokens: value }); }} />
        <div className="field">
          <label htmlFor="limit">{t.limit}</label>
          <select id="limit" className="short" value={office.limit} aria-describedby="limit-hint" onChange={(event) => { done(window.office.setLimit(Number(event.target.value))); }}>
            {Array.from({ length: MAX_LIMIT }, (_, index) => <option key={index} value={index + 1}>{index + 1}</option>)}
          </select>
          <p className="hint" id="limit-hint">{t.limitHint}</p>
        </div>
      </div>
      {failed && <p className="error" role="alert">{texts.officeProblems['not-saved']}</p>}
      {unpriced.length > 0 && <p className="service-limit">{fill(t.unpriced, { names: unpriced.map(({ name }) => name).join(', ') })}</p>}
      <ServiceLimit connections={connections} texts={texts} />
    </div>
  );
}

interface LimitFieldProps {
  id: string;
  label: string;
  unit: string;
  hint: string;
  wrongText: string;
  value: string;
  read: (typed: string) => number | null;
  /** Null means no limit. */
  onChange: (value: number | null) => void;
}

/** Saved when the person leaves the field or presses Enter, not after every digit. */
function LimitField({ id, label, unit, hint, wrongText, value, read, onChange }: LimitFieldProps) {
  const [typed, setTyped] = useState(value);
  const [wrong, setWrong] = useState(false);
  const save = (): void => {
    if (typed.trim() === value) {
      setWrong(false);
      return;
    }
    const next = typed.trim() === '' ? null : read(typed);
    const isWrong = next === null && typed.trim() !== '';
    setWrong(isWrong);
    if (!isWrong) onChange(next);
  };
  return (
    <form className="field" noValidate onSubmit={(event) => { event.preventDefault(); save(); }}>
      <label htmlFor={id}>{label}</label>
      <div className="with-unit">
        <input id={id} type="text" inputMode="decimal" autoComplete="off" maxLength={20} value={typed} aria-invalid={wrong} aria-describedby={`${id}-hint`}
          onChange={(event) => { setTyped(event.target.value); }} onBlur={save} />
        <span>{unit}</span>
      </div>
      <p className={wrong ? 'wrong' : 'hint'} id={`${id}-hint`} role={wrong ? 'alert' : undefined}>{wrong ? wrongText : hint}</p>
    </form>
  );
}
