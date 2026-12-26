import { useEffect, useState } from 'react';
import type { OfficeProblem, OfficeResult, OfficeView } from '../shared/office';
import type { UpdateState } from '../shared/updates';

/** The office as it is now. The page only gets a signal about a change and asks for the rest itself. */
export function useOffice(initial: OfficeView): OfficeView {
  const [office, setOffice] = useState(initial);
  useEffect(() => {
    let asked = 0;
    let shown = 0;
    const refresh = (): void => {
      const number = ++asked;
      window.office.getOffice().then((next) => {
        // An older answer must not replace a newer one.
        if (number < shown) return;
        shown = number;
        setOffice(next);
      }, () => undefined);
    };
    const stop = window.office.onOfficeChange(refresh);
    refresh();
    // At midnight "today" begins again, although nothing has changed in the office.
    const timer = setInterval(refresh, 60_000);
    return () => {
      shown = Infinity;
      clearInterval(timer);
      stop();
    };
  }, []);
  return office;
}

/** Whether there is a newer version of the program. */
export function useUpdate(): UpdateState {
  const [update, setUpdate] = useState<UpdateState>({ kind: 'idle' });
  useEffect(() => {
    const refresh = (): void => { window.office.getUpdate().then(setUpdate, () => undefined); };
    const stop = window.office.onUpdateChange(refresh);
    refresh();
    return stop;
  }, []);
  return update;
}

/** Runs one request at a time and remembers why the last one was refused. */
export function useAction(): { busy: boolean; problem: OfficeProblem | null; run: (request: () => Promise<OfficeResult | null>, onDone?: (id: string) => void) => void } {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<OfficeProblem | null>(null);
  return {
    busy, problem,
    run: (request, onDone) => {
      if (busy) return;
      setBusy(true);
      setProblem(null);
      request().then((result) => {
        setBusy(false);
        if (result?.ok) onDone?.(result.id);
        else if (result) setProblem(result.problem);
      }, () => {
        setBusy(false);
        setProblem('unexpected');
      });
    },
  };
}

const drafts = new Map<string, string>();
/** Words that are not sent yet stay when the person looks at another screen and comes back. */
export function useDraft(name: string): [string, (text: string) => void] {
  const [text, setText] = useState(drafts.get(name) ?? '');
  return [text, (next) => {
    if (next === '') drafts.delete(name);
    else drafts.set(name, next);
    setText(next);
  }];
}

/**
 * When the thing under the keyboard disappears (an answered question, a stopped task), the browser forgets
 * the place. Then the heading of the screen takes it, so the next Tab does not begin from the menu.
 */
export function useKeptFocus(): void {
  useEffect(() => {
    let last: Element | null = null;
    const remember = (event: FocusEvent): void => { last = event.target instanceof Element ? event.target : null; };
    const observer = new MutationObserver(() => {
      if (!last || last.isConnected || document.activeElement !== document.body) return;
      last = null;
      document.querySelector<HTMLElement>('h1')?.focus({ preventScroll: true });
    });
    document.addEventListener('focusin', remember);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      document.removeEventListener('focusin', remember);
      observer.disconnect();
    };
  }, []);
}
