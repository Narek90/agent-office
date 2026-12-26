import type { ConnectionView, PageName, Service } from '../shared/connections';
import { dollars, spentWords, whole } from '../shared/money';
import type { OfficeView } from '../shared/office';
import { dayOf, limitState, nearLimit, onDay, sum, tokensOf, type Spent } from '../shared/spending';
import { fill, type Language, type Texts } from '../shared/texts';
import { PageLink } from './ProblemNote';
import type { ScreenProps } from './parts';

/** Without a condition it is everything, also what the HR agent has used. */
export const spentToday = (office: OfficeView, matches?: (task: OfficeView['tasks'][number]) => boolean): Spent => {
  const today = dayOf(new Date());
  const parts = matches ? office.tasks.filter(matches).map(({ spent }) => spent) : [office.hiring, office.planning, ...office.tasks.map(({ spent }) => spent)];
  return sum(parts.map((spent) => onDay(spent, today)));
};

/** Only a picture: the same is always said in words beside it. */
function Bar({ used, limit, mark = false }: { used: number; limit: number; mark?: boolean }) {
  return (
    <div className={`bar bar-${limitState(used, limit)}`} aria-hidden="true">
      <span style={{ width: `${String(Math.min(100, used / limit * 100))}%` }} />
      {mark && <i style={{ left: `${String(nearLimit * 100)}%` }} />}
    </div>
  );
}

/** Always in sight, in the side panel. */
export function TodayCard({ office, texts, language, go }: Omit<ScreenProps, 'from'>) {
  const t = texts.spending;
  const { dayMoney } = office.spendingLimits;
  const today = spentToday(office);
  const { cost } = today;
  const state = limitState(cost, dayMoney);
  const amount = spentWords({ ...today, unpriced: false }, texts, language);
  return (
    <section className={`today today-${state}`} aria-label={t.today}>
      <p>{t.today}</p>
      <p className="today-sum">{amount}</p>
      {dayMoney !== null && <><p>{fill(t.from, { limit: dollars(dayMoney, language) })}</p><Bar used={cost} limit={dayMoney} mark /></>}
      <div className="today-more">
        {dayMoney === null ? <p>{t.noLimit}</p> : state === 'reached' ? <p>{t.reached}</p> : (
          <p>{fill(t.left, { money: dollars(dayMoney - cost, language) })} {state === 'near' ? t.near : fill(t.willWarn, { money: dollars(dayMoney * nearLimit, language) })}</p>
        )}
        {today.unpriced && <p>{t.alsoUnknown}</p>}
        <button type="button" className="link" onClick={() => { go({ name: 'settings' }); }}>{dayMoney === null ? t.setLimit : t.changeLimit}</button>
      </div>
    </section>
  );
}

/** The same on the main screen in words, so that nobody misses it. */
export function MoneyNote({ office, texts, language, go }: Omit<ScreenProps, 'from'>) {
  const t = texts.spending;
  const { dayMoney } = office.spendingLimits;
  const { cost } = spentToday(office);
  const state = limitState(cost, dayMoney);
  if (dayMoney === null || state === 'fine') return null;
  return (
    <div className={state === 'near' ? 'warning-note' : 'error'} role="status">
      <b>{texts.moneyNews[state]}</b>
      <p>{fill(t.of, { spent: dollars(cost, language), limit: dollars(dayMoney, language) })}. {state === 'near' ? t.nearText : t.reachedText}{' '}
        <button type="button" className="link" onClick={() => { go({ name: 'settings' }); }}>{t.changeLimit}</button></p>
    </div>
  );
}

/** What one task has used, on its screen. */
export function TaskMoney({ task, office, texts, language }: { task: OfficeView['tasks'][number]; office: OfficeView; texts: Texts; language: Language }) {
  const t = texts.spending;
  const { taskTokens } = office.spendingLimits;
  const spent = sum(task.spent);
  const all = tokensOf(spent);
  const state = limitState(task.portion, taskTokens);
  return (
    <section className="task-money" aria-label={t.title}>
      <h2>{t.title}</h2>
      <p className="money">{all === 0 ? t.nothing : spentWords(spent, texts, language)}</p>
      {taskTokens !== null && all > 0 && (
        <>
          <Bar used={task.portion} limit={taskTokens} />
          <p className="hint">{fill(t.portion, { percent: String(Math.floor(task.portion / taskTokens * 100)), used: whole(task.portion, language), limit: whole(taskTokens, language) })}
            {task.portion < all && ` ${t.portionFrom}`}</p>
          {state === 'near' && <p className="warning-note">{t.taskNear}</p>}
        </>
      )}
      {all > 0 && (
        <details>
          <summary>{fill(t.tokens, { count: whole(all, language) })}</summary>
          <dl className="numbers">
            {(['input', 'cacheRead', 'cacheWrite', 'output'] as const).map((kind) => <div key={kind}><dt>{t.kinds[kind]}</dt><dd>{whole(spent[kind], language)}</dd></div>)}
          </dl>
          {spent.unpriced && <p className="hint">{t.unknownWhy}</p>}
          {spent.estimated && <p className="hint">{t.aboutWhy}</p>}
          <p className="hint">{t.exact}</p>
        </details>
      )}
    </section>
  );
}

const limitPages: Partial<Record<Service, PageName>> = { anthropic: 'anthropic-limits', openrouter: 'openrouter-key' };
/** Our limit works only here; the one at the service also covers mistakes of this program and a stolen key. */
export function ServiceLimit({ connections, texts }: { connections: readonly Pick<ConnectionView, 'service'>[]; texts: Texts }) {
  const t = texts.spending;
  const used = [...new Set(connections.map(({ service }) => service))].filter((service) => service !== 'ollama');
  if (used.length === 0) return null;
  return (
    <div className="service-limit">
      <b>{t.service}</b>
      <p>{t.serviceText}</p>
      {used.map((service) => {
        const page = limitPages[service];
        return page && <p key={service}><PageLink page={page} label={fill(t.servicePage, { name: texts.connect.services[service].name })} texts={texts} /></p>;
      })}
    </div>
  );
}
