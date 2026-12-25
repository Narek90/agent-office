import { Fragment, useState } from 'react';
import { begunAt, byDay, everything, findTasks, historyStates, periods, type HistoryFilter, type Period } from '../shared/history';
import { fill, type Language, type Texts } from '../shared/texts';
import { Avatar, Heading, StateMark, taskLine, whoAndWhere, type ScreenProps } from './parts';

/** Thousands of rows at once would make the window slow. */
const portion = 100;

interface HistoryProps extends ScreenProps { filter: HistoryFilter; onFilter: (filter: HistoryFilter) => void }

export function HistoryScreen({ office, texts, language, go, filter, onFilter }: HistoryProps) {
  const t = texts.history;
  const [most, setMost] = useState(portion);
  const now = new Date();
  const queued = office.tasks.filter(({ state }) => state === 'queued').length;
  const found = findTasks(office.tasks, filter, now);
  const change = (changes: Partial<HistoryFilter>): void => {
    setMost(portion);
    onFilter({ ...filter, ...changes });
  };
  const filtered = JSON.stringify(filter) !== JSON.stringify(everything);
  const used = (id: string, name: 'workerId' | 'projectId'): boolean => office.tasks.some((task) => task[name] === id);

  return (
    <>
      <Heading title={t.title} lead={t.lead} />
      {office.tasks.length > queued && (
        <>
          <div className="filters">
            <div className="field">
              <label htmlFor="history-text">{t.search}</label>
              <input id="history-text" type="search" autoComplete="off" maxLength={200} value={filter.text} onChange={(event) => { change({ text: event.target.value }); }} />
            </div>
            <Choice id="history-worker" label={t.worker} all={t.allWorkers} value={filter.workerId} items={office.workers.filter(({ id }) => used(id, 'workerId'))} onChange={(workerId) => { change({ workerId }); }} />
            <Choice id="history-project" label={t.project} all={t.allProjects} value={filter.projectId} items={office.projects.filter(({ id }) => used(id, 'projectId'))} onChange={(projectId) => { change({ projectId }); }} />
            <div className="field">
              <label htmlFor="history-period">{t.period}</label>
              <select id="history-period" value={filter.period} onChange={(event) => { change({ period: event.target.value as Period }); }}>
                {periods.map((code) => <option key={code} value={code}>{t.periods[code]}</option>)}
              </select>
            </div>
          </div>
          <div className="chips" role="group" aria-label={t.state}>
            {historyStates.map((state) => (
              <button key={state} type="button" aria-pressed={state === filter.state} onClick={() => { change({ state }); }}>{t.states[state]}</button>
            ))}
          </div>
          <div className="actions">
            <p role="status">{fill(t.found, { count: String(found.length) })}</p>
            {filtered && <button type="button" className="link" onClick={() => { change(everything); }}>{t.reset}</button>}
          </div>
        </>
      )}
      {found.length === 0 ? (
        <section className="card empty">
          <h2>{filtered ? t.none.title : t.empty.title}</h2>
          <p>{filtered ? t.none.text : t.empty.text}</p>
          {!filtered && office.workers.some(({ fired }) => !fired) && (
            <div className="actions"><button type="button" className="main-button" onClick={() => { go({ name: 'give', workerId: null, projectId: null }); }}>{texts.office.give}</button></div>
          )}
        </section>
      ) : (
        <section className="card">
          <table className="history">
            <thead>
              <tr><th scope="col">{t.task}</th><th scope="col" className="wide">{t.worker}</th><th scope="col" className="wide">{t.project}</th><th scope="col">{t.begun}</th><th scope="col">{t.state}</th></tr>
            </thead>
            <tbody>
              {byDay(found.slice(0, most)).map(({ day, tasks }) => (
                <Fragment key={day}>
                  <tr className="day"><th scope="rowgroup" colSpan={5}>{dayWords(new Date(day), now, texts, language)}</th></tr>
                  {tasks.map((task) => {
                    const place = whoAndWhere(task, office);
                    return place && (
                      <tr key={task.id}>
                        <td>
                          <div className="history-task">
                            <Avatar worker={place.worker} workers={office.workers} />
                            <span>
                              <button type="button" className="link" onClick={() => { go({ name: 'task', taskId: task.id }); }}>{task.title}</button>
                              <small className="narrow">{place.worker.name}, {place.project.name}</small>
                              {task.reason && <small>{taskLine(task, office, texts)}</small>}
                            </span>
                          </div>
                        </td>
                        <td className="wide">{place.worker.name}</td>
                        <td className="wide">{place.project.name}</td>
                        <td>{new Intl.DateTimeFormat(language, { timeStyle: 'short' }).format(new Date(begunAt(task)))}</td>
                        <td><StateMark state={task.state} texts={texts} /></td>
                      </tr>
                    );
                  })}
                </Fragment>
              ))}
            </tbody>
          </table>
          {found.length > most && <div className="actions"><button type="button" className="button" onClick={() => { setMost(most + portion); }}>{t.more}</button></div>}
        </section>
      )}
      {queued > 0 && <p>{fill(t.queued, { count: String(queued) })} <button type="button" className="link" onClick={() => { go({ name: 'office' }); }}>{t.seeQueue}</button></p>}
    </>
  );
}

function Choice({ id, label, all, value, items, onChange }: { id: string; label: string; all: string; value: string | null; items: { id: string; name: string }[]; onChange: (value: string | null) => void }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value ?? ''} onChange={(event) => { onChange(event.target.value || null); }}>
        <option value="">{all}</option>
        {items.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </div>
  );
}

function dayWords(day: Date, now: Date, texts: Texts, language: Language): string {
  const sameYear = day.getFullYear() === now.getFullYear();
  const words = new Intl.DateTimeFormat(language, { day: 'numeric', month: 'long', ...(sameYear ? {} : { year: 'numeric' }) }).format(day);
  if (day.toDateString() === now.toDateString()) return fill(texts.history.today, { day: words });
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  return day.toDateString() === yesterday.toDateString() ? fill(texts.history.yesterday, { day: words }) : words;
}
