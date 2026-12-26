import { useEffect, useRef, useState } from 'react';
import type { ConnectionView } from '../shared/connections';
import type { HrProblem } from '../shared/hr';
import { dollars, readDollars } from '../shared/money';
import type { Worker } from '../shared/office';
import { isDayMoney } from '../shared/spending';
import { headOf, placesOf } from '../shared/structure';
import { defaultTeamLimit, longestPart, longestTitle, mostParts, type TeamDraft, type TeamPart } from '../shared/team-work';
import { fill, texts as allTexts, type Texts } from '../shared/texts';
import { problemWords } from './HrAgent';
import { Icon, type IconName } from './Icon';
import { Avatar, BackLink, Heading, jobOf, ProblemLine, type ScreenProps } from './parts';
import { useAction, useDraft } from './useOffice';

type Plan = Omit<TeamDraft, 'limit'>;

/** The plan is kept like other unsent words: making it again would cost money. */
export function GiveTeam(props: ScreenProps & { connections: ConnectionView[] }) {
  const [saved, setSaved] = useDraft('team-plan');
  const plan = saved === '' ? null : JSON.parse(saved) as Plan;
  const save = (next: Plan | null): void => { setSaved(next ? JSON.stringify(next) : ''); };
  return plan ? <PlanForm key="plan" {...props} plan={plan} onChange={save} /> : <TaskForm key="task" {...props} onPlan={save} />;
}

/** Any language: the position could have been written before the language was changed. */
const isLeader = (worker: Worker, texts: Texts): boolean =>
  Object.values(allTexts).some(({ teamWork }) => new RegExp(teamWork.leaderLike, 'i').test(jobOf(worker, texts)));

/** First the one whom the company has put above the others. */
const leaderOf = (workers: readonly Worker[], texts: Texts): string => headOf(placesOf(workers))
  ?? (workers.find(({ rank }) => rank === 'director') ?? workers.find(({ rank }) => rank === 'manager') ?? workers.find((worker) => isLeader(worker, texts)) ?? workers[0])?.id ?? '';

function TaskForm({ office, texts, go, from, onPlan }: ScreenProps & { onPlan: (plan: Plan) => void }) {
  const t = texts.teamWork;
  const workers = office.workers.filter(({ fired }) => !fired);
  const projects = office.projects.filter(({ removed }) => !removed);
  const [text, setText] = useDraft('team');
  const [chosenProject, setProject] = useState(projects.length === 1 ? projects[0]?.id ?? '' : '');
  const [out, setOut] = useState<string[]>([]);
  const [leadId, setLead] = useState(() => leaderOf(workers, texts));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<HrProblem | null>(null);
  const adding = useAction();
  const working = useRef(false);
  // Nobody waits for the plan after the screen is closed, so nobody has to pay for the rest of it.
  useEffect(() => () => { if (working.current) void window.office.cancelAsking(); }, []);

  const choose = (id: string): void => {
    setProject(id);
    if (problem === 'task-folder') setProblem(null);
  };
  const ask = (): void => {
    if (working.current) return;
    if (chosenProject === '') {
      setProblem('task-folder');
      return;
    }
    const end = (): void => { working.current = false; setBusy(false); };
    working.current = true;
    setBusy(true);
    setProblem(null);
    const workerIds = workers.map(({ id }) => id).filter((id) => !out.includes(id));
    window.office.planTeam({ projectId: chosenProject, leadId, workerIds, text }).then((result) => {
      end();
      if (result.ok) onPlan({ projectId: chosenProject, leadId, text, parts: result.parts });
      else setProblem(result.problem);
    }, () => { end(); setProblem('unexpected'); });
  };

  return (
    <form className="form" noValidate onSubmit={(event) => { event.preventDefault(); ask(); }}>
      <BackLink texts={texts} go={go} from={from} />
      <Heading title={t.title} lead={t.lead} />
      <div className="with-side">
        <div className="fields">
          <div className="field">
            <label htmlFor="team-text">{t.what}</label>
            <textarea id="team-text" rows={7} maxLength={20_000} value={text} aria-invalid={problem === 'task-text'} aria-describedby="team-hint" onChange={(event) => { setText(event.target.value); }} />
            <p className="hint" id="team-hint">{t.whatHint}</p>
          </div>
          <fieldset className="options">
            <legend>{t.where}</legend>
            {projects.length === 0 && <p className="hint whole">{texts.give.noFolders}</p>}
            {projects.map((project) => (
              <label key={project.id} className="option">
                <input type="radio" name="project" checked={chosenProject === project.id} onChange={() => { choose(project.id); }} />
                <span><b>{project.name}</b><small>{project.path}</small></span>
              </label>
            ))}
          </fieldset>
          <ProblemLine problem={adding.problem} texts={texts} />
          <div className="actions">
            <button type="button" className="button" onClick={() => { adding.run(() => window.office.addProject(), choose); }}>{texts.projects.add}</button>
          </div>
          <fieldset className="options options-people">
            <legend>{t.who}</legend>
            <p className="hint whole">{t.whoHint}</p>
            {workers.map((worker) => (
              <label key={worker.id} className="option option-person">
                <input type="checkbox" checked={!out.includes(worker.id)} onChange={(event) => { setOut(event.target.checked ? out.filter((id) => id !== worker.id) : [...out, worker.id]); }} />
                <Avatar worker={worker} workers={office.workers} />
                <span><b>{worker.name}</b><small>{jobOf(worker, texts)}</small><small>{texts.modes[worker.mode].name}</small></span>
              </label>
            ))}
          </fieldset>
          <div className="field">
            <label htmlFor="team-lead">{t.leader}</label>
            <WorkerSelect id="team-lead" value={leadId} workers={workers} texts={texts} onChange={setLead} hint="team-lead-hint" />
            <p className="hint" id="team-lead-hint">{t.leaderHint}</p>
          </div>
        </div>
        <aside className="card">
          <h2>{t.how}</h2>
          <ol className="how">{t.steps.map((step) => <li key={step}>{step}</li>)}</ol>
          <p role="status">{busy && t.planBusy}</p>
          {problem && <p className="error" role="alert">{problemWords(problem, texts)}</p>}
          <button type="submit" className="main-button" aria-disabled={busy}>{t.plan}</button>
          {busy && <button type="button" className="link" onClick={() => { void window.office.cancelAsking(); }}>{t.cancel}</button>}
        </aside>
      </div>
    </form>
  );
}

function PlanForm({ office, texts, language, go, from, connections, plan, onChange }: ScreenProps & { connections: ConnectionView[]; plan: Plan; onChange: (plan: Plan | null) => void }) {
  const t = texts.teamWork;
  const workers = office.workers.filter(({ fired }) => !fired);
  const { busy, problem, run } = useAction();
  const [, setText] = useDraft('team');
  const [money, setMoney] = useState(() => dollars(defaultTeamLimit, language).replace(/[\s$]/g, ''));
  const [wrong, setWrong] = useState(false);
  const { parts } = plan;
  const put = (next: TeamPart[]): void => { onChange({ ...plan, parts: next }); };
  const change = (index: number, changes: Partial<TeamPart>): void => { put(parts.map((part, place) => (place === index ? { ...part, ...changes } : part))); };
  const move = (index: number, to: number): void => {
    const next = parts.filter((_, place) => place !== index);
    const part = parts[index];
    if (part) next.splice(to, 0, part);
    put(next);
  };
  const taking = new Set([plan.leadId, ...parts.map(({ workerId }) => workerId)]);
  const unpriced = office.workers.filter(({ id, connectionId, modelId }) => (
    taking.has(id) && connections.find((connection) => connection.id === connectionId)?.models.find((model) => model.id === modelId)?.price === null));

  const start = (): void => {
    const limit = money.trim() === '' ? null : readDollars(money);
    const isWrong = money.trim() !== '' && !isDayMoney(limit);
    setWrong(isWrong);
    if (!isWrong) run(() => window.office.startTeam({ ...plan, limit }), (teamId) => { setText(''); onChange(null); go({ name: 'team', teamId }); });
  };

  return (
    <form className="form" noValidate onSubmit={(event) => { event.preventDefault(); start(); }}>
      <BackLink texts={texts} go={go} from={from} />
      <Heading title={t.planTitle} lead={t.planLead} />
      <div className="with-side">
        <div className="fields">
          <ol className="plan">
            {parts.map((part, index) => {
              const number = String(index + 1);
              const tool = (icon: IconName, words: string, onClick: () => void) => (
                <button type="button" className="icon-button" aria-label={fill(words, { number })} title={fill(words, { number })} onClick={onClick}><Icon name={icon} /></button>
              );
              return (
                <li key={index} className="card" aria-label={fill(t.part, { number })}>
                  <div className="card-head">
                    <h2>{fill(t.part, { number })}</h2>
                    <div className="actions">
                      {index > 0 && tool('earlier', t.earlier, () => { move(index, index - 1); })}
                      {index < parts.length - 1 && tool('later', t.later, () => { move(index, index + 1); })}
                      {parts.length > 1 && tool('close', t.remove, () => { put(parts.filter((_, place) => place !== index)); })}
                    </div>
                  </div>
                  <div className="two">
                    <div className="field">
                      <label htmlFor={`part-title-${number}`}>{t.partTitle}</label>
                      <input id={`part-title-${number}`} type="text" autoComplete="off" maxLength={longestTitle} value={part.title} onChange={(event) => { change(index, { title: event.target.value }); }} />
                    </div>
                    <div className="field">
                      <label htmlFor={`part-worker-${number}`}>{t.partWorker}</label>
                      <WorkerSelect id={`part-worker-${number}`} value={part.workerId} workers={workers} texts={texts} onChange={(workerId) => { change(index, { workerId }); }} />
                    </div>
                  </div>
                  <div className="field">
                    <label htmlFor={`part-text-${number}`}>{t.partText}</label>
                    <textarea id={`part-text-${number}`} rows={5} maxLength={longestPart} value={part.text} aria-invalid={problem === 'team-part' && part.text.trim() === ''} onChange={(event) => { change(index, { text: event.target.value }); }} />
                  </div>
                  {index > 0 && (
                    <label className="check">
                      <input type="checkbox" checked={part.together} onChange={(event) => { change(index, { together: event.target.checked }); }} />
                      <span><b>{t.together}</b><small>{t.togetherHint}</small></span>
                    </label>
                  )}
                </li>
              );
            })}
          </ol>
          {parts.length < mostParts && (
            <div className="actions">
              <button type="button" className="button" onClick={() => { put([...parts, { workerId: workers[0]?.id ?? '', title: '', text: '', together: false }]); }}>{t.add}</button>
            </div>
          )}
        </div>
        <aside className="card">
          <p>{fill(t.then, { name: office.workers.find(({ id }) => id === plan.leadId)?.name ?? '' })}</p>
          <div className="field">
            <label htmlFor="team-limit">{t.limit}</label>
            <div className="with-unit">
              <input id="team-limit" type="text" inputMode="decimal" autoComplete="off" maxLength={20} value={money} aria-invalid={wrong} aria-describedby="team-limit-hint" onChange={(event) => { setMoney(event.target.value); }} />
              <span>$</span>
            </div>
            <p className={wrong ? 'wrong' : 'hint'} id="team-limit-hint" role={wrong ? 'alert' : undefined}>{wrong ? t.limitWrong : t.limitHint}</p>
          </div>
          {unpriced.length > 0 && <p className="warning-note">{fill(t.unpriced, { names: unpriced.map(({ name }) => name).join(', ') })}</p>}
          <ProblemLine problem={problem} texts={texts} />
          <button type="submit" className="main-button" aria-disabled={busy}>{t.start}</button>
          <button type="button" className="link" onClick={() => { onChange(null); }}>{t.back}</button>
        </aside>
      </div>
    </form>
  );
}

function WorkerSelect({ id, value, workers, texts, hint, onChange }: { id: string; value: string; workers: readonly Worker[]; texts: Texts; hint?: string; onChange: (id: string) => void }) {
  // Somebody could have been fired since the plan was made.
  const known = workers.some((worker) => worker.id === value);
  return (
    <select id={id} value={known ? value : ''} aria-describedby={hint} onChange={(event) => { onChange(event.target.value); }}>
      {!known && <option value="" disabled />}
      {workers.map((worker) => <option key={worker.id} value={worker.id}>{worker.name}, {jobOf(worker, texts)}</option>)}
    </select>
  );
}
