import { copyFileSync, mkdirSync, unlinkSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import type { FileChange } from '../shared/office';
import { exists, NONE, printOf, type FileCopy, type Print } from './file-copies';

/** All edits of one file in one task, from the first to the last. */
type Chain = readonly [FileCopy, ...FileCopy[]];

export function chainsOf(copies: readonly FileCopy[]): Map<string, Chain> {
  const chains = new Map<string, [FileCopy, ...FileCopy[]]>();
  for (const copy of copies) {
    const key = copy.path.toLowerCase();
    const chain = chains.get(key);
    if (chain) chain.push(copy);
    else chains.set(key, [copy]);
  }
  return chains;
}

export function stateOf(chain: Chain): Pick<FileChange, 'kind' | 'state'> {
  const [first] = chain;
  let current: Print | null;
  try {
    current = printOf(first.path);
  } catch {
    // For example, a folder has taken its place or another program has locked it.
    current = null;
  }
  const kind = first.before === NONE ? 'new' : current === NONE ? 'deleted' : 'changed';
  if (current === first.before) return { kind, state: 'same' };
  if (first.copy !== null && !isWhole(first)) return { kind, state: 'no-copy' };
  // Each edit must begin where the previous one ended. Otherwise a person, a command or another worker was there in between.
  const own = current !== null && chain.every((step, index) => step.after !== null && step.after === (chain[index + 1]?.before ?? current));
  return { kind, state: own ? 'ready' : 'conflict' };
}

/** Puts the file back as it was before the first edit. Throws when it did not work; our copy stays. */
export function putBack(chain: Chain): void {
  const [first] = chain;
  if (first.copy === null) unlinkSync(first.path);
  // Into the same file, so that its rights in Windows do not change.
  else {
    mkdirSync(dirname(first.path), { recursive: true });
    copyFileSync(first.copy, first.path);
  }
  if (printOf(first.path) !== first.before) throw new Error('The file is not as it was');
}

/** Keeps the present version next to the file, for the person. */
export function keepBeside(path: string, mark: string): void {
  if (!exists(path)) return;
  const end = extname(path);
  for (let number = 1; ; number++) {
    const place = join(dirname(path), `${basename(path, end)} (${mark}${number > 1 ? ` ${String(number)}` : ''})${end}`);
    if (exists(place)) continue;
    copyFileSync(path, place);
    if (printOf(place) !== printOf(path)) throw new Error('The present version was not kept');
    return;
  }
}

function isWhole({ copy, before }: FileCopy): boolean {
  try {
    return copy !== null && printOf(copy) === before;
  } catch {
    return false;
  }
}
