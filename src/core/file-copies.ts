import { randomUUID } from 'node:crypto';
import { constants, copyFileSync, lstatSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

export interface FileCopy {
  /** The file of the person. */
  path: string;
  /** Our copy, or null when there was no such file before the edit. */
  copy: string | null;
  at: string;
}

/**
 * Copies files as they are before an edit. Throws when anything cannot be copied, and then the edit
 * must be refused.
 */
export function copyBeforeEdit(paths: readonly string[], folder: string): FileCopy[] {
  mkdirSync(folder, { recursive: true });
  return paths.map((path) => {
    const at = new Date().toISOString();
    if (!exists(path)) return { path, copy: null, at };
    const before = statSync(path);
    if (!before.isFile()) throw new Error('Only a file can be copied');
    const copy = join(folder, randomUUID());
    copyFileSync(path, copy, constants.COPYFILE_EXCL);
    if (statSync(copy).size !== before.size) throw new Error('The copy is not complete');
    return { path, copy, at };
  });
}

function exists(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) return false;
    throw error;
  }
}
