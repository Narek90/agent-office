import { statSync } from 'node:fs';
import { basename, dirname, join, parse, resolve, sep } from 'node:path';
import { findEngineSettings, realFolder } from '../engines/folder-guard';
import type { OfficeProblem } from '../shared/office';

export type FolderProblem = Extract<OfficeProblem, `folder-${string}`>;

export class FolderError extends Error {
  constructor(readonly problem: Exclude<FolderProblem, 'folder-already'>) {
    super(problem);
  }
}

const plain = (path: string): string => {
  const full = resolve(path).toLowerCase();
  return full.endsWith(sep) ? full : full + sep;
};

/** Windows does not tell upper case from lower case in names. */
export const inside = (path: string, folder: string): boolean => plain(path).startsWith(plain(folder));
/** The same folder, or one of them is somewhere inside the other. */
export const overlap = (a: string, b: string): boolean => inside(a, b) || inside(b, a);

export interface PrivatePlaces {
  home: string;
  /** Windows and the folders with programs. */
  system: readonly string[];
  /** Our own data with the keys. */
  own: readonly string[];
}

/** The full real path of a folder that may become a project, or an error that says why it may not. */
export function checkNewProject(folder: string, places: PrivatePlaces): string {
  const path = existing(folder);
  if (plain(parse(path).root) === plain(path)) throw new FolderError('folder-disk');
  if (inside(real(places.home), path)) throw new FolderError('folder-home');
  if ([...places.system, ...places.own].some((place) => overlap(path, real(place)))) throw new FolderError('folder-system');
  if (findEngineSettings(path) !== null) throw new FolderError('folder-unsafe');
  return path;
}

/** Just before work: the folder is still there, is the same one, and has got no hidden code. */
export function checkProject(path: string): void {
  if (plain(existing(path)) !== plain(path)) throw new FolderError('folder-missing');
  if (findEngineSettings(path) !== null) throw new FolderError('folder-unsafe');
}

/** Where a path really leads, also for a file that does not exist yet: a folder on the way can be a link. */
export function realPlace(path: string): string {
  const missing: string[] = [];
  for (let current = resolve(path); ; current = dirname(current)) {
    try {
      return join(realFolder(current), ...missing);
    } catch {
      if (dirname(current) === current) return resolve(path);
      missing.unshift(basename(current));
    }
  }
}

function existing(folder: string): string {
  try {
    if (statSync(folder).isDirectory()) return realFolder(folder);
  } catch { /* It is not there or cannot be opened. */ }
  throw new FolderError('folder-missing');
}

function real(folder: string): string {
  try {
    return realFolder(folder);
  } catch {
    return resolve(folder);
  }
}
