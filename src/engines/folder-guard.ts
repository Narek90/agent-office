import { lstatSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

/** The folder has files that OpenCode would run or obey without asking anybody. */
export class UnsafeFolderError extends Error {
  constructor(readonly path: string) {
    super(`The engine would run settings or code from ${path}`);
  }
}

const dangerous = [
  'opencode.json',
  'opencode.jsonc',
  join('.opencode', 'opencode.json'),
  join('.opencode', 'opencode.jsonc'),
  join('.opencode', 'plugin'),
  join('.opencode', 'plugins'),
];

/**
 * One folder can have several names: a link, or a short one such as RUNNER~1. The engine compares full
 * real paths, and with another name it takes the project itself for a foreign folder.
 */
export function realFolder(folder: string): string {
  const real = realpathSync.native(folder);
  // A network drive letter would turn into \\server\share, where many commands do not work.
  return real.startsWith('\\\\') ? resolve(folder) : real;
}

/**
 * OpenCode 1.19.6 loads add-ons from the project folder and the folders above it as soon as the folder
 * is used, even with --pure and OPENCODE_DISABLE_PROJECT_CONFIG. Nothing switches this off, so such
 * folders must never reach the engine.
 */
export function findEngineSettings(folder: string): string | null {
  // A link has different folders above it than the place it leads to.
  return search(resolve(folder)) ?? search(realPath(folder));
}

function search(folder: string): string | null {
  for (let current = folder; ; current = dirname(current)) {
    for (const name of dangerous) {
      const path = join(current, name);
      if (exists(path)) return path;
    }
    if (dirname(current) === current) return null;
  }
}

export function assertSafeFolder(folder: string): void {
  const found = findEngineSettings(folder);
  if (found !== null) throw new UnsafeFolderError(found);
}

function realPath(folder: string): string {
  try {
    return realpathSync.native(folder);
  } catch {
    return resolve(folder);
  }
}

function exists(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    // Only a certain "no" counts: a file that cannot be checked is treated as present.
    const code = (error as NodeJS.ErrnoException).code;
    return code !== 'ENOENT' && code !== 'ENOTDIR';
  }
}
