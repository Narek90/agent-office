import { useState } from 'react';
import type { ConnectionView } from '../shared/connections';
import { roles, type OfficeView } from '../shared/office';
import type { Language, Texts } from '../shared/texts';
import { Connections } from './Connections';
import { ModelSelect, useHiring } from './HireForm';
import { Icon } from './Icon';
import { Languages } from './Languages';
import { LogoMark } from './Logo';
import { Heading, ProblemLine } from './parts';
import type { Look } from './SettingsScreen';
import { useAction } from './useOffice';

interface FirstRunProps {
  connections: ConnectionView[];
  onConnections: (connections: ConnectionView[]) => void;
  office: OfficeView;
  texts: Texts;
  language: Language;
  onLook: (changes: Partial<Look>) => void;
  saveFailed: boolean;
  onDone: () => void;
}

const steps = ['model', 'folder', 'worker'] as const;
type Step = (typeof steps)[number];

/** Three steps from an empty program to the first worker. Everything is saved at once, so it goes on from the same place after a restart. */
export function FirstRun({ connections, onConnections, office, texts, language, onLook, saveFailed, onDone }: FirstRunProps) {
  const t = texts.firstRun;
  const hasFolder = office.projects.some(({ removed }) => !removed);
  const [step, setStep] = useState<Step>(connections.length === 0 ? 'model' : hasFolder ? 'worker' : 'folder');
  const place = steps.indexOf(step);

  return (
    <div className="first">
      <aside className="side first-side">
        <div className="brand">
          <LogoMark className="brand-mark" />
          <span className="wordmark brand-name">{texts.appName}</span>
        </div>
        <p className="first-lead">{t.leads[step]}</p>
        <ol className="steps">
          {steps.map((name, index) => (
            <li key={name} aria-current={name === step ? 'step' : undefined} className={index < place ? 'step-ready' : undefined}>
              <span className="step-mark" aria-hidden="true">{index < place ? <Icon name="done" /> : index + 1}</span>
              <span><b>{t.steps[name].name}</b><small>{index < place ? t.ready : t.steps[name].text}</small></span>
            </li>
          ))}
        </ol>
        <Languages texts={texts} language={language} onLanguage={(next) => { onLook({ language: next }); }} className="languages" option="language" />
      </aside>
      <main className="content content-narrow" key={step}>
        {saveFailed && <p className="error" role="alert">{texts.saveFailed}</p>}
        {step === 'model' && (
          <>
            {connections.length > 0 && <Heading title={texts.connections.title} lead={texts.connections.lead} />}
            <Connections connections={connections} onChange={onConnections} texts={texts} language={language} alone={connections.length === 0}
              onAdded={({ problem }) => { if (!problem) setStep('folder'); }} />
            {connections.length > 0 && <div className="actions"><button type="button" className="main-button" onClick={() => { setStep('folder'); }}>{t.next}</button></div>}
          </>
        )}
        {step === 'folder' && <FolderStep office={office} texts={texts} onBack={() => { setStep('model'); }} onNext={() => { setStep('worker'); }} />}
        {step === 'worker' && <WorkerStep {...{ office, connections, texts, language, onDone }} onBack={() => { setStep('folder'); }} />}
      </main>
    </div>
  );
}

function FolderStep({ office, texts, onBack, onNext }: { office: OfficeView; texts: Texts; onBack: () => void; onNext: () => void }) {
  const t = texts.firstRun.folder;
  const { problem, run } = useAction();
  const chosen = office.projects.findLast(({ removed }) => !removed);
  const choose = (): void => {
    run(async () => {
      const added = await window.office.addProject();
      // Another folder instead of the first one, not next to it.
      if (added?.ok && chosen && added.id !== chosen.id) await window.office.removeProject(chosen.id);
      return added;
    });
  };
  return (
    <>
      <Heading title={t.title} lead={t.lead} />
      {chosen ? (
        <section className="card">
          <div className="chosen">
            <span className="tile"><Icon name="projects" /></span>
            <div><h2>{chosen.name}</h2><p className="hint path">{chosen.path}</p></div>
            <button type="button" className="button" onClick={choose}>{t.other}</button>
          </div>
          <p className="state state-done"><Icon name="done" />{t.fits}</p>
        </section>
      ) : <div className="actions"><button type="button" className="main-button" onClick={choose}>{t.choose}</button></div>}
      <ProblemLine problem={problem} texts={texts} />
      <div className="two">
        <section>
          <h2>{t.can}</h2>
          <ul className="points">
            <li><Icon name="look" />{t.canRead}</li>
            <li><Icon name="undo" />{t.canEdit}</li>
            <li><Icon name="waiting" />{t.canLeave}</li>
          </ul>
        </section>
        <section>
          <h2>{t.cannot}</h2>
          <ul className="points points-no">
            {[t.disk, t.home].map(({ name, text }) => <li key={name}><Icon name="close" /><span><b>{name}</b><small>{text}</small></span></li>)}
          </ul>
        </section>
      </div>
      <p className="hint"><b>{t.why}</b> {t.whyText}</p>
      <div className="actions">
        {chosen && <button type="button" className="main-button" onClick={onNext}>{texts.firstRun.next}</button>}
        <button type="button" className="link" onClick={onBack}>{texts.nav.back}</button>
        <span className="hint">{t.later}</span>
      </div>
    </>
  );
}

function WorkerStep({ office, connections, texts, language, onBack, onDone }: Pick<FirstRunProps, 'office' | 'connections' | 'texts' | 'language' | 'onDone'> & { onBack: () => void }) {
  const t = texts.firstRun.worker;
  const { known, role, changeRole, name, setName, mode, model, setModel, busy, problem, submit } = useHiring({ office, connections, worker: null, texts, onDone });
  return (
    <form className="form" noValidate onSubmit={(event) => { event.preventDefault(); submit(); }}>
      <Heading title={t.title} lead={t.lead} />
      <fieldset className="options">
        <legend>{t.who}</legend>
        {roles.filter((code) => code !== 'custom').map((code) => (
          <label key={code} className="option">
            <input type="radio" name="role" checked={code === role} onChange={() => { changeRole(code); }} />
            <span><b>{texts.roles[code].name}</b><small>{texts.roles[code].text}</small></span>
          </label>
        ))}
        <p className="hint option-note">{t.custom}</p>
      </fieldset>
      <div className="two">
        <div className="field">
          <label htmlFor="worker-name">{texts.hire.name}</label>
          <input id="worker-name" type="text" autoComplete="off" maxLength={40} value={name} aria-invalid={problem === 'worker-name'} onChange={(event) => { setName(event.target.value); }} />
        </div>
        <div className="field">
          <label htmlFor="worker-model">{texts.hire.model}</label>
          <ModelSelect id="worker-model" value={model} wrong={problem === 'worker-model'} empty={texts.hire.chooseModel} onChange={setModel} {...{ known, connections, texts, language }} />
        </div>
      </div>
      <p className="note"><b>{texts.modes[mode].name}.</b> {texts.modes[mode].text}. {texts.modes.hint} {t.later}</p>
      <ProblemLine problem={problem} texts={texts} />
      <div className="actions">
        <button type="submit" className="main-button" aria-disabled={busy}>{t.submit}</button>
        <button type="button" className="link" onClick={onBack}>{texts.nav.back}</button>
      </div>
    </form>
  );
}
