import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';

/** The engine version is fixed. To update it, change all three values and repeat the engine tests. */
export const engine = {
  version: '1.19.6',
  url: 'https://registry.npmjs.org/opencode-windows-x64-baseline/-/opencode-windows-x64-baseline-1.19.6.tgz',
  integrity: 'sha512-oUE9xI2iSucbdg4agPyQZeEpR3Ma06I2cchvWi6tUujSFAiLj4WjkYfMSxNRjIwOkVhDQ3Sh840bweMzRTExNg==',
};

/** File search for the engine. Without it the engine would download a program from GitHub by itself. */
export const search = {
  version: '1.18.0',
  url: 'https://registry.npmjs.org/@vscode/ripgrep-win32-x64/-/ripgrep-win32-x64-1.18.0.tgz',
  integrity: 'sha512-KNPvtElldqILHdnAetujPaowkNbpqJy3ssIGGN6F6Kve9Qi+nNLI2DN01O83JjCEVQbCzl8Ov3QZ9Eov3BR8Dg==',
};

/** @param {Uint8Array} data @param {string} integrity */
export function matchesIntegrity(data, integrity) {
  const [algorithm, expected] = integrity.split(/-(.*)/s);
  if (algorithm !== 'sha512' || !expected) return false;
  return createHash('sha512').update(data).digest('base64') === expected;
}

/**
 * Finds one file in a .tgz by its name, ignoring folders. Nothing else is unpacked.
 * @param {Uint8Array} archive @param {string} name
 * @returns {Buffer | null}
 */
export function extractFile(archive, name) {
  const tar = gunzipSync(archive);
  let offset = 0;
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    const path = header.subarray(0, 100).toString('utf8').replace(/\0.*$/s, '');
    if (path === '') return null;
    const size = Number.parseInt(header.subarray(124, 136).toString('ascii'), 8);
    if (!Number.isSafeInteger(size) || size < 0) throw new Error('The archive is damaged');
    const start = offset + 512;
    const type = header[156];
    if ((type === 0 || type === 48) && path.split('/').pop() === name) {
      if (start + size > tar.length) throw new Error('The archive is cut short');
      return tar.subarray(start, start + size);
    }
    offset = start + Math.ceil(size / 512) * 512;
  }
  return null;
}
