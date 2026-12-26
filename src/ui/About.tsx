import { useState } from 'react';
import { isActive, type OfficeView } from '../shared/office';
import { fill, type Texts } from '../shared/texts';
import type { UpdateState } from '../shared/updates';

/** In the side panel, so that a new version is noticed without a window over the work. */
export function UpdateCard({ version, texts, onOpen }: { version: string; texts: Texts; onOpen: () => void }) {
  return (
    <div className="update-card" role="status">
      <p>{fill(texts.about.readyTitle, { version })}</p>
      <button type="button" className="link" onClick={onOpen}>{texts.about.install}</button>
    </div>
  );
}

export function About({ office, texts, update, version }: { office: OfficeView; texts: Texts; update: UpdateState; version: string }) {
  const t = texts.about;
  const [installing, setInstalling] = useState(false);
  const [licensesFailed, setLicensesFailed] = useState(false);
  const running = office.tasks.filter(isActive).length;
  const busy = update.kind === 'checking' || update.kind === 'downloading';
  return (
    <>
      <div className="card">
        <div>
          <p><b>{texts.appName} {version}</b></p>
          <p className="hint" role="status">{fill(t.states[update.kind], { version: 'version' in update ? update.version : '' })}</p>
          {update.kind === 'ready' && <p className="hint">{t.installHint}{running > 0 && ` ${fill(t.running, { count: String(running) })}`}</p>}
        </div>
        <div className="actions">
          {update.kind === 'ready' && (
            <button type="button" className="main-button" aria-disabled={installing} onClick={() => {
              if (installing) return;
              setInstalling(true);
              window.office.installUpdate().catch(() => { setInstalling(false); });
            }}>{installing ? t.installing : t.install}</button>
          )}
          {update.kind !== 'ready' && update.kind !== 'off' && (
            <button type="button" className="button" aria-disabled={busy} onClick={() => { if (!busy) void window.office.checkUpdate().catch(() => undefined); }}>{t.check}</button>
          )}
          <button type="button" className="link" onClick={() => {
            window.office.openLicenses().then(() => { setLicensesFailed(false); }, () => { setLicensesFailed(true); });
          }}>{t.licenses}</button>
          {licensesFailed && <span role="alert">{t.licensesFailed}</span>}
        </div>
      </div>
      <Report texts={texts} />
    </>
  );
}

type Result = 'saved' | 'failed' | 'notMade';

/** The person sees every word before it is saved. */
function Report({ texts }: { texts: Texts }) {
  const t = texts.report;
  const [text, setText] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const show = (): void => {
    setResult(null);
    window.office.makeReport().then(setText, () => { setResult('notMade'); });
  };
  const save = (): void => {
    setResult(null);
    window.office.saveReport().then((saved) => { if (saved !== 'cancelled') setResult(saved); }, () => { setResult('failed'); });
  };
  return (
    <section className="card" aria-labelledby="report-title">
      <div>
        <h3 id="report-title" className="column-title">{t.title}</h3>
        <p className="hint">{text === null ? t.lead : t.contents}</p>
      </div>
      {text !== null && <pre className="report" tabIndex={0} aria-labelledby="report-title">{text}</pre>}
      <div className="actions">
        {text === null
          ? <button type="button" className="button" onClick={show}>{t.show}</button>
          : <>
              <button type="button" className="main-button" onClick={save}>{t.save}</button>
              <button type="button" className="link" onClick={() => { setText(null); setResult(null); }}>{t.hide}</button>
            </>}
        {result !== null && <span role={result === 'saved' ? 'status' : 'alert'}>{t[result]}</span>}
      </div>
    </section>
  );
}
