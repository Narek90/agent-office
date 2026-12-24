import { useState } from 'react';
import type { PageName, Problem, Service } from '../shared/connections';
import type { Texts } from '../shared/texts';

/** The page where the person can fix this problem, if we know one. */
function pageFor(service: Service, problem: Problem): { page: PageName; label: 'key' | 'money' | 'download' | 'models' } | null {
  if (service === 'ollama') {
    if (problem === 'ollama-off') return { page: 'ollama-download', label: 'download' };
    return problem === 'ollama-empty' ? { page: 'ollama-models', label: 'models' } : null;
  }
  if (service === 'other') return null;
  if (problem === 'no-money') return { page: `${service}-money`, label: 'money' };
  return problem.startsWith('key-') ? { page: `${service}-key`, label: 'key' } : null;
}

export function PageLink({ page, label, texts }: { page: PageName; label: string; texts: Texts }) {
  const [failed, setFailed] = useState(false);
  const open = (): void => {
    window.office.openPage(page).then(() => { setFailed(false); }, () => { setFailed(true); });
  };
  return (
    <>
      <button type="button" className="link" onClick={open}>{label}</button>
      {failed && <span role="alert"> {texts.pages.failed}</span>}
    </>
  );
}

export function ProblemNote({ service, problem, texts, id }: { service: Service; problem: Problem; texts: Texts; id?: string }) {
  const page = pageFor(service, problem);
  return (
    <div className="error" role="alert" id={id}>
      <b>{texts.problems[problem].title}</b>
      <p>{texts.problems[problem].text} {page && <PageLink page={page.page} label={texts.pages[page.label]} texts={texts} />}</p>
    </div>
  );
}
