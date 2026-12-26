import { useEffect, useRef, useState, type ReactNode } from 'react';
import { services, type ConnectionResult, type ConnectionView, type Problem, type Service } from '../shared/connections';
import { fill, type Texts } from '../shared/texts';
import { PageLink, ProblemNote } from './ProblemNote';

interface ConnectFormProps {
  texts: Texts;
  /** A connection that needs a new key; without it the form adds a service. */
  replacing: ConnectionView | null;
  /** Nothing is connected yet, so there is nowhere to go back to. */
  first: boolean;
  /** The form is the whole screen, so its title is the main one. */
  alone: boolean;
  onResult: (result: ConnectionResult) => void;
  onCancel: () => void;
}

const addressProblems: readonly Problem[] = ['address-format', 'address-insecure', 'address-wrong'];

export function ConnectForm({ texts, replacing, first, alone, onResult, onCancel }: ConnectFormProps) {
  const t = texts.connect;
  const [service, setService] = useState<Service>(replacing?.service ?? 'anthropic');
  const [key, setKey] = useState('');
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [model, setModel] = useState('');
  const [needsModel, setNeedsModel] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    if (!first) title.current?.focus();
    return () => { alive.current = false; };
  }, [first]);

  // After a refusal the cursor goes to the field that has to be corrected.
  useEffect(() => {
    if (problem) form.current?.querySelector<HTMLInputElement>('[aria-invalid=true]')?.focus();
  }, [problem]);

  const submit = (): void => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    const request = replacing ? window.office.replaceKey({ id: replacing.id, key }) : window.office.addConnection({ service, key, name, address, model });
    request.then((result) => {
      if (result.ok) setKey('');
      if (!alive.current) {
        if (result.ok) onResult(result);
        return;
      }
      setBusy(false);
      if (result.ok) {
        onResult(result);
        return;
      }
      setProblem(result.problem);
      if (result.problem === 'model-needed') setNeedsModel(true);
    }, () => {
      setBusy(false);
      setProblem('unexpected');
    });
  };

  const Title = alone ? 'h1' : 'h3';
  const wrongKey = problem?.startsWith('key-') ?? false;
  const wrongAddress = problem !== null && addressProblems.includes(problem);
  const wrongModel = problem === 'model-needed' || problem === 'model-wrong';
  const paidCheck = service === 'anthropic' || service === 'other';
  const keyPage = service === 'anthropic' || service === 'openrouter' ? `${service}-key` as const : null;

  const keyField = (label: string): ReactNode => (
    <Field id="key" label={label} hint={<>{t.keyHint} {keyPage && <PageLink page={keyPage} label={t.whereKey} texts={texts} />}</>}
      value={key} onChange={setKey} wrong={wrongKey} secret />
  );

  return (
    <form ref={form} className="connect" noValidate onSubmit={(event) => { event.preventDefault(); submit(); }}>
      <header>
        <Title className={alone ? undefined : 'card-title'} ref={title} tabIndex={-1}>{replacing ? fill(t.replaceTitle, { name: replacing.name || t.services[service].name }) : first ? t.title : t.addTitle}</Title>
        <p className="lead">{replacing ? t.replaceLead : t.lead}</p>
      </header>
      {!replacing && (
        <fieldset className="options" disabled={busy}>
          <legend>{t.where}</legend>
          {services.map((code) => (
            <label key={code} className="option">
              <input type="radio" name="service" checked={code === service} onChange={() => { setService(code); setProblem(null); setKey(''); }} />
              <span><b>{t.services[code].name}</b><small>{t.services[code].text}</small></span>
            </label>
          ))}
        </fieldset>
      )}
      {replacing && keyField(t.newKey)}
      {!replacing && keyPage && keyField(fill(t.key, { name: t.services[service].name }))}
      {!replacing && service === 'ollama' && (
        <section>
          <h2>{t.ollama}</h2>
          <p className="hint">{t.ollamaHint} <PageLink page="ollama-download" label={t.ollamaPage} texts={texts} /></p>
        </section>
      )}
      {!replacing && service === 'other' && (
        <section className="fields">
          <h2>{t.otherData}</h2>
          <Field id="address" label={t.address} hint={t.addressHint} value={address} onChange={setAddress} wrong={wrongAddress} />
          {needsModel && <Field id="model" label={t.model} hint={t.modelHint} value={model} onChange={setModel} wrong={wrongModel} />}
          {keyField(`${t.otherKey} (${t.optional})`)}
          <Field id="name" label={`${t.name} (${t.optional})`} value={name} onChange={setName} wrong={false} />
        </section>
      )}
      <section>
        {!replacing && <h2>{t.check}</h2>}
        <p className="hint">{paidCheck ? t.costs : t.free} {service !== 'ollama' && t.limit}{' '}
          {service === 'anthropic' && <PageLink page="anthropic-limits" label={fill(texts.spending.servicePage, { name: t.services.anthropic.name })} texts={texts} />}</p>
        {problem && <ProblemNote service={service} problem={problem} texts={texts} id="problem" />}
        <div className="actions">
          <button type="submit" className="main-button" aria-disabled={busy}>{busy ? t.busy : service === 'ollama' ? t.find : t.submit}</button>
          {!first && <button type="button" className="button" onClick={onCancel}>{t.cancel}</button>}
        </div>
      </section>
    </form>
  );
}

interface FieldProps {
  id: string;
  label: string;
  hint?: ReactNode;
  value: string;
  onChange: (value: string) => void;
  wrong: boolean;
  secret?: boolean;
}

function Field({ id, label, hint, value, onChange, wrong, secret = false }: FieldProps) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} type={secret ? 'password' : 'text'} autoComplete="off" spellCheck={false} value={value} maxLength={1_000}
        aria-invalid={wrong} aria-describedby={[wrong ? 'problem' : '', hint ? `${id}-hint` : ''].join(' ').trim() || undefined}
        onChange={(event) => { onChange(event.target.value); }} />
      {hint && <p className="hint" id={`${id}-hint`}>{hint}</p>}
    </div>
  );
}
