// Collects the licenses of everything that is inside the installed program into resources/licenses.txt.
// Electron and Chromium put their own files beside the program.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { engine, extractFile, matchesIntegrity, search } from './engine-package.mjs';

const root = join(import.meta.dirname, '..');
/** These become part of the window when it is built. */
const inWindow = ['react', 'react-dom', 'scheduler', '@fontsource-variable/geologica', '@fontsource-variable/unbounded'];

/** @param {string} url */
async function get(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`Download failed: ${response.status} ${url}`);
  return new Uint8Array(await response.arrayBuffer());
}

/** @param {string} folder */
function fromPackage(folder) {
  const { name, version, license } = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
  const file = readdirSync(folder).find((item) => /^licen[cs]e/i.test(item));
  // Some small packages only name their license. Then the name and the address are all that exists.
  const text = file ? readFileSync(join(folder, file), 'utf8') : `License: ${license}\nhttps://www.npmjs.com/package/${name}`;
  return { title: `${name} ${version}`, text };
}

const archive = await get(search.url);
if (!matchesIntegrity(archive, search.integrity)) throw new Error('The package of ripgrep does not match its checksum.');
const packaged = extractFile(archive, 'LICENSE');
if (!packaged) throw new Error('The package of ripgrep has no license.');
const text = (/** @type {Uint8Array} */ data) => Buffer.from(data).toString('utf8');
const programs = [
  { title: 'Офис агентов (Agent Office), https://github.com/Narek90/agent-office', text: readFileSync(join(root, 'LICENSE'), 'utf8') },
  { title: `OpenCode ${engine.version}, https://github.com/anomalyco/opencode`, text: text(await get(`https://raw.githubusercontent.com/anomalyco/opencode/v${engine.version}/LICENSE`)) },
  { title: `ripgrep, https://github.com/BurntSushi/ripgrep`, text: text(await get('https://raw.githubusercontent.com/BurntSushi/ripgrep/15.0.0/LICENSE-MIT')) },
  { title: `@vscode/ripgrep ${search.version}`, text: text(packaged) },
];
const list = execFileSync('npm ls --omit=dev --all --parseable', { cwd: root, encoding: 'utf8', shell: true });
const folders = [...inWindow.map((name) => join(root, 'node_modules', name)), ...list.trim().split(/\r?\n/).filter((folder) => folder.includes('node_modules') && !folder.includes('@emnapi'))];
const all = [...programs, ...[...new Set(folders)].map(fromPackage)];
const line = '='.repeat(80);
writeFileSync(join(root, 'resources', 'licenses.txt'), `${all.map((item) => `${line}\n${item.title}\n${line}\n\n${item.text.replace(/\r\n/g, '\n').trim()}\n`).join('\n')}`, 'utf8');
console.log(`Licenses: ${all.length}`);
