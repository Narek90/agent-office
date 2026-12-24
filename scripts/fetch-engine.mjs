// Downloads the fixed OpenCode version and its search helper into engine/. They are too large for Git.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { engine, extractFile, matchesIntegrity, search } from './engine-package.mjs';

const folder = join(import.meta.dirname, '..', 'engine');

/** @param {string} file */
function versionOf(file) {
  try {
    return execFileSync(file, ['--version'], { encoding: 'utf8', timeout: 30_000, windowsHide: true }).trim();
  } catch {
    return null;
  }
}

/** @param {{ url: string, integrity: string }} source @param {string} name */
async function download(source, name) {
  const response = await fetch(source.url, { signal: AbortSignal.timeout(300_000) });
  if (!response.ok) throw new Error(`Download failed: ${response.status} ${response.statusText}`);
  const archive = new Uint8Array(await response.arrayBuffer());
  if (!matchesIntegrity(archive, source.integrity)) {
    throw new Error('The downloaded file does not match its checksum and was not saved.');
  }
  const program = extractFile(archive, name);
  if (!program) throw new Error(`${name} is not in the package.`);
  return program;
}

/** @param {string} target @param {Uint8Array} content @param {(version: string | null) => boolean} isRight */
function save(target, content, isRight) {
  const temporary = target.replace(/\.exe$/, '.download.exe');
  mkdirSync(dirname(target), { recursive: true });
  try {
    writeFileSync(temporary, content);
    const version = versionOf(temporary);
    if (!isRight(version)) throw new Error(`Unexpected version: ${version}.`);
    renameSync(temporary, target);
  } finally {
    rmSync(temporary, { force: true });
  }
}

async function getEngine() {
  const target = join(folder, 'opencode.exe');
  if (existsSync(target) && versionOf(target) === engine.version) {
    console.log(`Engine ${engine.version} is already here.`);
    return;
  }
  console.log(`Downloading engine ${engine.version}...`);
  save(target, await download(engine, 'opencode.exe'), (version) => version === engine.version);
  console.log(`Engine ${engine.version} is ready: ${target}`);
}

async function getSearch() {
  // A folder of its own: it is on the search path of the engine, and nothing else should be.
  const target = join(folder, 'tools', 'rg.exe');
  const mark = join(folder, 'search-version.txt');
  if (existsSync(target) && existsSync(mark) && readFileSync(mark, 'utf8') === search.version && versionOf(target)) {
    console.log(`Search helper ${search.version} is already here.`);
    return;
  }
  save(target, await download(search, 'rg.exe'), (version) => version !== null && version.startsWith('ripgrep '));
  writeFileSync(mark, search.version);
  console.log(`Search helper ${search.version} is ready: ${target}`);
}

if (process.platform !== 'win32') {
  console.log('The engine is only needed on Windows, skipping.');
} else {
  await Promise.all([getEngine(), getSearch()]);
}
