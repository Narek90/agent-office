import { useEffect, useState } from 'react';
import type { OfficeProblem, OfficeResult, OfficeView } from '../shared/office';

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
    return () => {
      shown = Infinity;
      stop();
    };
  }, []);
  return office;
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
