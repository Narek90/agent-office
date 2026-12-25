import type { Dirent } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';

/** Files that usually hold passwords and keys. The engine has the same list in its settings, see opencode-config.ts. */
const secret = /^\.env|\.env(\..*)?$|\.(pem|key|pfx|p12|kdbx|ppk)$|id_rsa|id_ed25519|id_ecdsa|credentials|\.npmrc$|\.pypirc$|\.netrc$|\.git-credentials$/i;
/** The same names inside the text of a command. */
const secretInText = /(^|[^\w])\.env\b|\w\.env\b|\.(pem|pfx|p12|kdbx|ppk)\b|\w\.key\b|id_rsa|id_ed25519|id_ecdsa|credentials|\.npmrc|\.pypirc|\.netrc/i;

export const isSecretFile = (path: string): boolean => secret.test(basename(path)) || /credentials/i.test(path);
export const mentionsSecret = (command: string): boolean => secretInText.test(command);

/**
 * Whether searching here could show lines of a secret file. Anything that could not be looked through
 * counts as "yes", and so does a folder with too many files to look through quickly.
 */
export async function mayHaveSecrets(path: string, most = 30_000): Promise<boolean> {
  if (isSecretFile(path)) return true;
  try {
    if (!(await stat(path)).isDirectory()) return false;
    const folders = [path];
    let left = most;
    for (let folder = folders.pop(); folder !== undefined; folder = folders.pop()) {
      const entries: Dirent[] = await readdir(folder, { withFileTypes: true });
      left -= entries.length;
      if (left < 0) return true;
      for (const entry of entries) {
        if (isSecretFile(entry.name)) return true;
        if (entry.isDirectory()) folders.push(join(folder, entry.name));
      }
    }
    return false;
  } catch {
    return true;
  }
}
