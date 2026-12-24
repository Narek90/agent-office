import { useEffect } from 'react';
import type { Texts } from '../shared/texts';
import { LogoMark } from './Logo';

/** Long enough for the seats to reach the table and the name to be read. */
const DURATION_MS = 2600;

export function StartScreen({ texts, onDone }: { texts: Texts; onDone: () => void }) {
  useEffect(() => {
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = setTimeout(onDone, still ? 0 : DURATION_MS);
    window.addEventListener('keydown', onDone);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', onDone);
    };
    // The parent passes a new function on each render; the timer must start only once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <button type="button" className="start" aria-label={texts.start.skip} onClick={onDone}>
      <LogoMark className="start-mark" />
      <span className="start-words">
        <span className="wordmark start-name">{texts.appName}</span>
        <span className="start-status">{texts.start.status}</span>
      </span>
    </button>
  );
}
