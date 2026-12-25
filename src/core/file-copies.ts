import { createHash } from 'node:crypto';
import { copyFileSync, lstatSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** The fingerprint of a file, or "none" when there is no file. */
export type Print = string;
export const NONE: Print = 'none';

export interface FileCopy {
  /** The file of the person. */
  path: string;
  /** Our copy, or null when there was no such file before the edit. */
  copy: string | null;
  at: string;
  before: Print;
  /** Null until the engine tells that the edit is over; stays null when we never learned that. */
  after: Print | null;
  /** The step of the worker that made the edit. */
  callId: string;
}

/**
 * Copies files as they are before an edit. Throws when anything cannot be copied, and then the edit
 * must be refused.
 */
export function copyBeforeEdit(paths: readonly string[], folder: string, callId: string): FileCopy[] {
  mkdirSync(folder, { recursive: true });
  return paths.map((path) => {
    const at = new Date().toISOString();
    if (!exists(path)) return { path, copy: null, at, before: NONE, after: null, callId };
    if (!statSync(path).isFile()) throw new Error('Only a file can be copied');
    const before = printOf(path);
    // The name comes from the content, so the same content is kept only once.
    const copy = join(folder, before);
    if (!exists(copy) || printOf(copy) !== before) copyFileSync(path, copy);
    if (printOf(copy) !== before) throw new Error('The copy is not the same as the file');
    return { path, copy, at, before, after: null, callId };
  });
}

/** Throws when something is there but cannot be read. */
export function printOf(path: string): Print {
  return exists(path) ? createHash('sha256').update(readFileSync(path)).digest('hex') : NONE;
}

export function exists(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) return false;
    throw error;
  }
}
