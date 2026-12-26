import { useState } from 'react';
import { levels, type ConnectionView } from '../shared/connections';
import { longestPosition, type HrProposal } from '../shared/hr';
import { modes, roles, type Mode, type OfficeView, type Role, type Worker } from '../shared/office';
import { above, newcomer, placesOf, ranks, type Rank, type StaffPlace } from '../shared/structure';
import { fill, languages, texts as allTexts, type Language, type Texts } from '../shared/texts';
import { priceText } from './Models';
import { HrAgent } from './HrAgent';
import { Avatar, BackLink, Heading, jobOf, ProblemLine, type ScreenProps } from './parts';
import { Structure } from './Structure';
import { useAction } from './useOffice';

interface HireFormProps extends ScreenProps { connections: ConnectionView[]; worker: Worker | null }

const usualMode: Record<Role, Mode> = { programmer: 'edit', reviewer: 'look', tester: 'edit', writer: 'edit', researcher: 'look', custom: 'edit' };
const instructionOf = (role: Role, texts: Texts): string => (role === 'custom' ? '' : texts.roles[role].instruction);
const serviceName = (connection: ConnectionView, texts: Texts): string => connection.name || texts.connect.services[connection.service].name;
const modelKey = (connectionId: string, modelId: string): string => JSON.stringify([connectionId, modelId]);

interface Hiring { office: OfficeView; connections: ConnectionView[]; worker: Worker | null; texts: Texts; onDone: () => void }

/** What is chosen for a worker, and how it is saved. */
export function useHiring({ office, connections, worker, texts, onDone }: Hiring) {
  const suggestions = connections.flatMap((connection) => levels.flatMap((level) => {
    const model = connection.models.find(({ id }) => id === connection.suggested[level]);
    return model ? [{ key: modelKey(connection.id, model.id), level, model, connection }] : [];
  }));
  const known = new Set(connections.flatMap(({ id, models }) => models.map((model) => modelKey(id, model.id))));

  const [role, setRole] = useState<Role>(worker?.role ?? 'programmer');
  const [position, setPosition] = useState(worker?.position ?? '');
  const [name, setName] = useState(() => worker?.name ?? texts.hire.names.split(', ').find((free) => !office.workers.some((other) => other.name === free)) ?? '');
  const [instruction, setInstruction] = useState(worker?.instruction ?? instructionOf('programmer', texts));
  const [mode, setMode] = useState<Mode>(worker?.mode ?? 'edit');
  const [model, setModel] = useState(() => {
    if (worker) return modelKey(worker.connectionId, worker.modelId);
    return suggestions.find(({ level }) => level === 'regular')?.key ?? [...known][0] ?? '';
  });
  const [rank, setRank] = useState<Rank>(worker?.rank ?? 'specialist');
  const [managerId, setManager] = useState<string | null>(worker?.managerId ?? null);
  const [offered, setOffered] = useState<StaffPlace[]>([]);
  const [withOthers, setWithOthers] = useState(true);
  const { busy, problem, run } = useAction();

  const self = worker?.id ?? newcomer;
  const present = placesOf(office.workers).filter(({ workerId }) => workerId !== self);
  const isHere = (id: string | null): boolean => id === null || id === self || present.some(({ workerId }) => workerId === id);
  /** What the HR agent wants to change for the others. */
  const others = offered.filter((next) => isHere(next.managerId) && present.some((place) => place.workerId === next.workerId && (place.rank !== next.rank || place.managerId !== next.managerId)));
  const company: StaffPlace[] = [
    ...present.map((place) => (withOthers ? others.find(({ workerId }) => workerId === place.workerId) : undefined) ?? place), { workerId: self, rank, managerId: isHere(managerId) ? managerId : null },
  ];
  const place = { rank, setRank, managerId, setManager, others, withOthers, setWithOthers, company, self };

  const changeRole = (next: Role): void => {
    // Words that the person wrote themselves are not replaced.
    if (instruction.trim() === '' || languages.some((language) => instruction === instructionOf(role, allTexts[language]))) setInstruction(instructionOf(next, texts));
    setMode(usualMode[next]);
    setRole(next);
  };
  /** The person has asked for it, so it replaces what was in the form. */
  const accept = (proposal: HrProposal, asked: string): void => {
    setRole('custom');
    setPosition(proposal.position);
    setInstruction(proposal.instruction);
    setMode(proposal.mode);
    setRank(proposal.rank);
    setManager(proposal.managerId);
    setOffered(proposal.company);
    setWithOthers(true);
    const fitting = suggestions.filter(({ level }) => level === proposal.level);
    const best = fitting.find(({ connection }) => asked.startsWith(JSON.stringify([connection.id]).slice(0, -1))) ?? fitting[0];
    setModel(best?.key ?? asked);
  };
  const submit = (): void => {
    const [connectionId = '', modelId = ''] = known.has(model) ? JSON.parse(model) as string[] : [];
    run(() => window.office.saveWorker({ id: worker?.id ?? null, name, role, position: role === 'custom' ? position : '', instruction, connectionId, modelId, mode,
      rank, managerId: isHere(managerId) ? managerId : null, others: withOthers ? others : [] }), onDone);
  };
  return { suggestions, known, accept, role, changeRole, position, setPosition, name, setName, instruction, setInstruction, mode, setMode, model, setModel, busy, problem, submit, place };
}

function CompanyPlace({ place, name, office, texts, wrong }: { place: ReturnType<typeof useHiring>['place']; name: string; office: OfficeView; texts: Texts; wrong: boolean }) {
  const t = texts.structure;
  const { rank, setRank, managerId, setManager, others, withOthers, setWithOthers, company, self } = place;
  // Those who are under this worker cannot be above it.
  const free = company.filter(({ workerId }) => workerId !== self && !above(workerId, company).includes(self)).map(({ workerId }) => office.workers.find(({ id }) => id === workerId)).filter((one) => one !== undefined);
  return (
    <fieldset className="options">
      <legend>{t.place}</legend>
      <div className="field">
        <label htmlFor="worker-rank">{t.rank}</label>
        <select id="worker-rank" value={rank} onChange={(event) => { setRank(ranks.find((code) => code === event.target.value) ?? rank); }}>
          {ranks.map((code) => <option key={code} value={code}>{t.ranks[code]}</option>)}
        </select>
      </div>
      <div className="field">
        <label htmlFor="worker-overseer">{t.overseer}</label>
        <select id="worker-overseer" value={free.some(({ id }) => id === managerId) ? managerId ?? '' : ''} aria-invalid={wrong} aria-describedby="overseer-hint" onChange={(event) => { setManager(event.target.value || null); }}>
          <option value="">{t.nobody}</option>
          {free.map((one) => <option key={one.id} value={one.id}>{one.name}, {jobOf(one, texts)}</option>)}
        </select>
      </div>
      <p className="hint whole" id="overseer-hint">{t.hint}</p>
      {others.length > 0 && (
        <label className="check whole">
          <input type="checkbox" checked={withOthers} onChange={(event) => { setWithOthers(event.target.checked); }} />
          <span><b>{t.others}</b><small>{fill(t.othersHint, { count: String(others.length) })}</small></span>
        </label>
      )}
      {company.length > 1 && <div className="card whole"><h3>{t.title}</h3><Structure places={company} workers={office.workers} fresh={name} texts={texts} /></div>}
    </fieldset>
  );
}

/** All models of all services in one list. */
export function ModelSelect({ id, value, known, connections, wrong, empty, texts, language, onChange }: {
  id: string; value: string; known: ReadonlySet<string>; connections: ConnectionView[]; wrong: boolean; empty: string; texts: Texts; language: Language; onChange: (model: string) => void;
}) {
  return (
    <select id={id} value={known.has(value) ? value : ''} aria-invalid={wrong} onChange={(event) => { onChange(event.target.value); }}>
      {!known.has(value) && <option value="" disabled>{empty}</option>}
      {connections.map((connection) => (
        <optgroup key={connection.id} label={serviceName(connection, texts)}>
          {connection.models.map((item) => {
            const level = levels.find((code) => connection.suggested[code] === item.id);
            return <option key={item.id} value={modelKey(connection.id, item.id)}>{`${level ? `${texts.models.levels[level].name}: ` : ''}${item.name} (${priceText(item, texts, language)})`}</option>;
          })}
        </optgroup>
      ))}
    </select>
  );
}

export function HireForm({ office, connections, worker, texts, language, go, from }: HireFormProps) {
  const t = texts.hire;
  const {
    suggestions, known, accept, role, changeRole, position, setPosition, name, setName, instruction, setInstruction, mode, setMode, model, setModel, busy, problem, submit, place,
  } = useHiring({ office, connections, worker, texts, onDone: () => { go({ name: 'office' }); } });
  const [other, setOther] = useState(!suggestions.some(({ key }) => key === model));

  return (
    <form className="form" noValidate onSubmit={(event) => { event.preventDefault(); submit(); }}>
      <BackLink texts={texts} go={go} from={from} />
      <Heading title={worker ? fill(t.changeTitle, { name: worker.name }) : t.title} lead={worker ? t.changeLead : t.lead} />
      {!worker && <HrAgent {...{ suggestions, known, connections, workers: office.workers, texts, language }} onReady={(proposal, asked) => { accept(proposal, asked); setOther(suggestions.length === 0); }} />}
      <div className="with-side">
        <div className="fields">
          <fieldset className="options">
            <legend>{t.role}</legend>
            {roles.map((code) => (
              <label key={code} className="option">
                <input type="radio" name="role" checked={code === role} onChange={() => { changeRole(code); }} />
                <span><b>{texts.roles[code].name}</b><small>{texts.roles[code].text}</small></span>
              </label>
            ))}
          </fieldset>
          {role === 'custom' && (
            <div className="field">
              <label htmlFor="worker-position">{t.position}</label>
              <input id="worker-position" type="text" autoComplete="off" maxLength={longestPosition} value={position} onChange={(event) => { setPosition(event.target.value); }} />
            </div>
          )}
          <div className="field">
            <label htmlFor="worker-name">{t.name}</label>
            <input id="worker-name" type="text" autoComplete="off" maxLength={40} value={name} aria-invalid={problem === 'worker-name'} onChange={(event) => { setName(event.target.value); }} />
          </div>
          <CompanyPlace {...{ place, name, office, texts }} wrong={problem === 'worker-manager'} />
          <fieldset className="options options-small">
            <legend>{t.model}</legend>
            {suggestions.map(({ key, level, model: suggested, connection }) => (
              <label key={key} className="option">
                <input type="radio" name="model" checked={!other && key === model} onChange={() => { setModel(key); setOther(false); }} />
                <span><b>{texts.models.levels[level].name}</b><small>{suggested.name}{connections.length > 1 && `, ${serviceName(connection, texts)}`}</small><small>{priceText(suggested, texts, language)}</small></span>
              </label>
            ))}
            {suggestions.length > 0 && (
              <label className="option">
                <input type="radio" name="model" checked={other} onChange={() => { setOther(true); }} />
                <span><b>{t.otherModel}</b></span>
              </label>
            )}
          </fieldset>
          {suggestions.length > 0 && <p className="hint">{texts.models.prices}</p>}
          {other && (
            <div className="field">
              <label htmlFor="worker-model">{t.chooseModel}</label>
              <ModelSelect id="worker-model" value={model} wrong={problem === 'worker-model'} empty={worker ? t.noModel : t.chooseModel} onChange={setModel} {...{ known, connections, texts, language }} />
            </div>
          )}
          <div className="field">
            <label htmlFor="worker-instruction">{t.instruction}</label>
            <textarea id="worker-instruction" rows={5} maxLength={20_000} value={instruction} aria-describedby="instruction-hint" onChange={(event) => { setInstruction(event.target.value); }} />
            <p className="hint" id="instruction-hint">{t.instructionHint}</p>
          </div>
          <fieldset className="options">
            <legend>{t.mode}</legend>
            {modes.map((code) => (
              <label key={code} className="option">
                <input type="radio" name="mode" checked={code === mode} onChange={() => { setMode(code); }} />
                <span><b>{texts.modes[code].name}</b><small>{texts.modes[code].text}</small></span>
              </label>
            ))}
          </fieldset>
          <p className="hint">{texts.modes.hint}</p>
          {mode === 'all' && <p className="error" role="status">{texts.modes.allWarning}</p>}
        </div>
        <aside className="card summary">
          <Avatar worker={{ id: worker?.id ?? '', name: name || '?' }} workers={office.workers} large />
          <h2>{name}</h2>
          <p className="hint">{jobOf({ role, position: role === 'custom' ? position : '' }, texts)}<br />{texts.modes[mode].name}</p>
          <ProblemLine problem={problem} texts={texts} />
          <button type="submit" className="main-button" aria-disabled={busy}>{worker ? t.save : t.submit}</button>
          <p className="hint">{t.free}</p>
        </aside>
      </div>
    </form>
  );
}
