// Downloads the fixed OpenCode version into engine/. The file is over 200 MB, so it is not in Git.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { engine, extractFile, matchesIntegrity } from './engine-package.mjs';

const folder = join(import.meta.dirname, '..', 'engine');
const target = join(folder, 'opencode.exe');
const temporary = join(folder, 'opencode.download.exe');

/** @param {string} file */
function versionOf(file) {
  try {
    return execFileSync(file, ['--version'], { encoding: 'utf8', timeout: 30_000, windowsHide: true }).trim();
  } catch {
    return null;
  }
}

if (process.platform !== 'win32') {
  console.log('The engine is only needed on Windows, skipping.');
} else if (existsSync(target) && versionOf(target) === engine.version) {
  console.log(`Engine ${engine.version} is already here.`);
} else {
  console.log(`Downloading engine ${engine.version}...`);
  const response = await fetch(engine.url, { signal: AbortSignal.timeout(300_000) });
  if (!response.ok) throw new Error(`Download failed: ${response.status} ${response.statusText}`);
  const archive = new Uint8Array(await response.arrayBuffer());
  if (!matchesIntegrity(archive, engine.integrity)) {
    throw new Error('The downloaded file does not match its checksum and was not saved.');
  }
  const program = extractFile(archive, 'opencode.exe');
  if (!program) throw new Error('opencode.exe is not in the package.');

  mkdirSync(folder, { recursive: true });
  try {
    writeFileSync(temporary, program);
    const version = versionOf(temporary);
    if (version !== engine.version) throw new Error(`Expected version ${engine.version}, got ${version}.`);
    renameSync(temporary, target);
  } finally {
    rmSync(temporary, { force: true });
  }
  console.log(`Engine ${engine.version} is ready: ${target}`);
}
