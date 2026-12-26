import { useEffect, useRef, useState } from 'react';
import { problems, type ConnectionView, type Level, type Problem } from '../shared/connections';
import { longestPosition, type HrProblem, type HrProposal } from '../shared/hr';
import type { OfficeProblem, Reason, Worker } from '../shared/office';
import { fill, type Language, type Texts } from '../shared/texts';
import { ModelSelect } from './HireForm';
import { reasonWords } from './parts';

interface HrAgentProps {
  suggestions: { key: string; level: Level }[];
  known: ReadonlySet<string>;
  connections: ConnectionView[];
  workers: readonly Worker[];
  texts: Texts;
  language: Language;
  /** Also gets the model that was asked. */
  onReady: (proposal: HrProposal, model: string) => void;
}

/** Studies a position once, when the person asks, and fills in the form of a new worker. */
export function HrAgent({ suggestions, known, connections, workers, texts, language, onReady }: HrAgentProps) {
  const t = texts.hr;
  const [position, setPosition] = useState('');
  const [model, setModel] = useState(() => (suggestions.find(({ level }) => level === 'strong') ?? suggestions[0])?.key ?? [...known][0] ?? '');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<HrProblem | null>(null);
  const [proposal, setProposal] = useState<HrProposal | null>(null);
  const working = useRef(false);
  // Nobody waits for the answer after the screen is closed, so nobody has to pay for the rest of it.
  useEffect(() => () => { if (working.current) void window.office.cancelAsking(); }, []);

  const ask = (): void => {
    if (working.current) return;
    const [connectionId = '', modelId = ''] = known.has(model) ? JSON.parse(model) as string[] : [];
    const end = (): void => { working.current = false; setBusy(false); };
    working.current = true;
    setBusy(true);
    setProblem(null);
    setProposal(null);
    window.office.askHr({ position, connectionId, modelId }).then((result) => {
      end();
      if (result.ok) {
        setProposal(result.proposal);
        onReady(result.proposal, model);
      } else setProblem(result.problem);
    }, () => { end(); setProblem('unexpected'); });
  };

  const manager = workers.find(({ id }) => id === proposal?.managerId);
  return (
    <section className="card hr" aria-labelledby="hr-title">
      <div className="card-head"><h2 id="hr-title">{t.title}</h2><p className="hint">{t.lead}</p></div>
      <div className="two">
        <div className="field">
          <label htmlFor="hr-position">{t.position}</label>
          <input id="hr-position" type="text" autoComplete="off" maxLength={longestPosition} value={position} placeholder={t.example} aria-invalid={problem === 'position'}
            onChange={(event) => { setPosition(event.target.value); }}
            // In a form this key would hire the worker.
            onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); if (!event.nativeEvent.isComposing) ask(); } }} />
        </div>
        <div className="field">
          <label htmlFor="hr-model">{t.model}</label>
          <ModelSelect id="hr-model" value={model} wrong={problem === 'worker-model'} empty={texts.hire.chooseModel} onChange={setModel} {...{ known, connections, texts, language }} />
        </div>
      </div>
      <p className="hint">{t.price}</p>
      <div className="actions">
        <button type="button" className="button" aria-disabled={busy} onClick={ask}>{proposal ? t.again : t.submit}</button>
        {busy && <button type="button" className="link" onClick={() => { void window.office.cancelAsking(); }}>{t.cancel}</button>}
      </div>
      <p role="status" className={busy || proposal ? undefined : 'empty-status'}>{busy ? t.busy : proposal && <b>{fill(t.ready, { position: proposal.position })}</b>}</p>
      {problem && <p className="error" role="alert">{problemWords(problem, texts)}</p>}
      {proposal && (
        <>
          {proposal.summary && <p>{proposal.summary}</p>}
          {proposal.limits && <p className="warning-note"><b>{t.limits}</b> {proposal.limits}</p>}
          {proposal.company.length > 1 && <p><b>{manager ? fill(texts.structure.chosen, { name: manager.name }) : texts.structure.noOne}</b> {proposal.why}</p>}
          {proposal.stack.length > 0 && <div><h3>{t.stack}</h3><Pairs items={proposal.stack} /></div>}
          {proposal.compared.length > 0 && <details><summary>{t.compared}</summary><Pairs items={proposal.compared} /></details>}
          <p className="hint">{t.source}</p>
        </>
      )}
    </section>
  );
}

function Pairs({ items }: { items: HrProposal['stack'] }) {
  return <ul className="hr-list">{items.map(({ name, text }, index) => <li key={index}><b>{name}</b><small>{text}</small></li>)}</ul>;
}

export function problemWords(problem: HrProblem, texts: Texts): string {
  if (problem === 'position') return texts.hr.needPosition;
  if (problem === 'no-answer') return texts.hr.noAnswer;
  if (Object.hasOwn(texts.officeProblems, problem) && !(problems as readonly string[]).includes(problem)) return texts.officeProblems[problem as OfficeProblem];
  const { title, text } = reasonWords(problem as Reason | Problem, texts);
  return `${title}. ${text}`;
}
