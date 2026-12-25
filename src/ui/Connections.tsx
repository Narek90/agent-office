import { useEffect, useRef, useState } from 'react';
import type { ConnectionResult, ConnectionView } from '../shared/connections';
import { fill, type Language, type Texts } from '../shared/texts';
import { ConnectForm } from './ConnectForm';
import { Models } from './Models';
import { ProblemNote } from './ProblemNote';

interface ConnectionsProps {
  connections: ConnectionView[];
  onChange: (connections: ConnectionView[]) => void;
  texts: Texts;
  language: Language;
  /** On the first start it is a screen of its own. */
  alone?: boolean;
  onAdded?: (connection: ConnectionView) => void;
}

export function Connections({ connections, onChange, texts, language, alone = false, onAdded }: ConnectionsProps) {
  const t = texts.connections;
  const [form, setForm] = useState<{ replacing: string | null } | null>(null);
  const [focused, setFocused] = useState<string | null>(null);

  if (form || connections.length === 0) {
    return (
      <ConnectForm key={form?.replacing ?? 'new'} texts={texts} first={connections.length === 0} alone={alone}
        replacing={connections.find(({ id }) => id === form?.replacing) ?? null}
        onCancel={() => { setForm(null); }}
        onResult={(result) => {
          onChange(result.connections);
          if (result.ok) {
            const { id } = result;
            const added = result.connections.find((connection) => connection.id === id);
            setFocused(id);
            if (added) onAdded?.(added);
          }
          setForm(null);
        }} />
    );
  }
  return (
    <>
      {connections.map((connection) => (
        <ConnectionCard key={connection.id} connection={connection} texts={texts} language={language} focus={connection.id === focused}
          onChange={onChange} onReplace={() => { setForm({ replacing: connection.id }); }} />
      ))}
      <div className="actions"><button type="button" className="button" onClick={() => { setForm({ replacing: null }); }}>{t.add}</button></div>
    </>
  );
}

interface CardProps {
  connection: ConnectionView;
  texts: Texts;
  language: Language;
  focus: boolean;
  onChange: (connections: ConnectionView[]) => void;
  onReplace: () => void;
}

function ConnectionCard({ connection, texts, language, focus, onChange, onReplace }: CardProps) {
  const t = texts.connections;
  const { id, service, problem, hasKey, smallContext } = connection;
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [failure, setFailure] = useState<'not-saved' | 'unexpected' | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (focus) heading.current?.focus(); }, [focus]);

  const run = (request: Promise<ConnectionResult>): void => {
    setBusy(true);
    setFailure(null);
    request.then((result) => {
      setBusy(false);
      // Other problems are kept in the connection itself.
      if (!result.ok && result.problem === 'not-saved') setFailure('not-saved');
      onChange(result.connections);
    }, () => {
      setBusy(false);
      setFailure('unexpected');
    });
  };
  const time = new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(connection.checkedAt));
  const shown = failure ?? problem;

  return (
    <article className="card" aria-busy={busy}>
      <header className="card-head">
        <h3 className="card-title" ref={heading} tabIndex={-1}>{connection.name || texts.connect.services[service].name}</h3>
        {!shown && <span className="ready">{t.ready}</span>}
        <p className="hint">{connection.address && `${connection.address}. `}{fill(t.checked, { time })}</p>
      </header>
      {shown && <ProblemNote service={service} problem={shown} texts={texts} />}
      {service === 'ollama' && !shown && (
        <p className={smallContext === null ? 'hint' : 'error'}>
          {smallContext === null ? t.ollamaContext : fill(t.smallContext, { count: new Intl.NumberFormat(language).format(smallContext) })}
        </p>
      )}
      <Models connection={connection} texts={texts} language={language} />
      {removing ? (
        <div className="actions" role="group" aria-label={t.removeSure}>
          <b>{t.removeSure}</b>
          <button type="button" className="danger-button" onClick={() => { setRemoving(false); run(window.office.removeConnection(id)); }}>{t.removeYes}</button>
          <button type="button" className="button" autoFocus onClick={() => { setRemoving(false); }}>{t.removeNo}</button>
        </div>
      ) : (
        <div className="actions">
          <button type="button" className="button" aria-disabled={busy} onClick={() => { if (!busy) run(window.office.checkConnection(id)); }}>
            {busy ? texts.connect.busy : t.again}
          </button>
          {(hasKey || service === 'other') && <button type="button" className="button" onClick={onReplace}>{t.replaceKey}</button>}
          <button type="button" className="link" onClick={() => { setRemoving(true); }}>{t.remove}</button>
        </div>
      )}
    </article>
  );
}
