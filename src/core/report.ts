import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { format } from 'node:util';

/** Something that must not be read by others, and the word that is shown in its place. */
export interface Hidden { text: string; as: string }

const secrets: [RegExp, string][] = [
  [/\b(https?:\/\/)[^\s/@"']+@/gi, '$1'],
  [/(\bhttps?:\/\/[^\s?#"']+)[?#][^\s"']*/gi, '$1'],
  [/\b(bearer|basic)\s+[^\s"',;]+/gi, '$1 ***'],
  [/((?:api[-_ ]?key|token|password|secret|authorization|cookie)["']?\s*[:=]\s*["']?)(?!(?:bearer|basic) \*)[^\s"',;}]+/gi, '$1***'],
  [/\b(?:sk|pk|rk|key|ghp|gho|ghs|github_pat|glpat|xox[a-z]|AKIA|AIza)[-_A-Za-z0-9]{8,}/g, '***'],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '***'],
  // Any long mix of letters and digits could be a key of a service that we do not know.
  [/(?=[\w+=-]*\d)(?=[\w+=-]*[A-Za-z])[\w+=-]{32,}/g, '***'],
];

/** Takes keys, addresses and names of folders out of a text. The person still sees the result before it is saved. */
export function clean(text: string, hidden: readonly Hidden[] = []): string {
  let result = text;
  // The longest first: a project inside the home folder must not leave its own name behind.
  for (const { text: found, as } of [...hidden].sort((a, b) => b.text.length - a.text.length)) {
    if (found.length < 3) continue;
    // The same folder may be written with other slashes, or doubled ones.
    const pattern = found.split(/[\\/]+/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[\\\\/]+');
    result = result.replace(new RegExp(pattern, 'gi'), () => as);
  }
  for (const [pattern, as] of secrets) result = result.replace(pattern, as);
  return result;
}

const longest = 200_000;
const shownLines = 100;

/** Remembers what went wrong in the program itself, for the report. Keys never get here in the first place. */
export class Journal {
  constructor(private readonly file: string, private readonly hidden: readonly Hidden[]) {
    const before = this.read();
    if (before.length > longest) this.attempt(() => { writeFileSync(file, before.slice(-longest / 2), 'utf8'); });
  }

  add(...parts: unknown[]): void {
    const text = clean(format(...parts), this.hidden).slice(0, 4_000);
    this.attempt(() => {
      mkdirSync(dirname(this.file), { recursive: true });
      appendFileSync(this.file, `${new Date().toISOString()} ${text}\n`, 'utf8');
    });
  }

  last(): string {
    return this.read().trimEnd().split('\n').slice(-shownLines).join('\n');
  }

  private read(): string {
    try {
      return readFileSync(this.file, 'utf8');
    } catch {
      return '';
    }
  }

  /** A full disk must not turn a small mistake into a big one. */
  private attempt(write: () => void): void {
    try {
      write();
    } catch { /* Nowhere to write about it. */ }
  }
}
