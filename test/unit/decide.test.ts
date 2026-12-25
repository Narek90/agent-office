import { mkdirSync, mkdtempSync, realpathSync, symlinkSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decide, grantOf, isPublicSite } from '../../src/core/tasks/decide';
import { readQuestion, type ReadQuestion } from '../../src/core/tasks/questions';
import { modes, type Mode } from '../../src/shared/office';

let root: string;
let project: string;
let own: string;
beforeAll(() => {
  root = realpathSync.native(mkdtempSync(join(tmpdir(), 'правила ')));
  [project, own] = [join(root, 'Проект'), join(root, 'Данные')];
  for (const path of [project, own, join(root, 'Чужое')]) mkdirSync(path);
  // A link inside the project that leads out of it.
  symlinkSync(join(root, 'Чужое'), join(project, 'ссылка'), 'junction');
  symlinkSync(own, join(project, 'данные'), 'junction');
});
afterAll(async () => { await rm(root, { recursive: true, force: true }); });

const ask = (action: string, details: Record<string, unknown>, patterns: string[] = []): ReadQuestion => readQuestion({ type: 'permission', sessionId: 's', id: 'q', action, patterns, details }, project);
const edit = (...path: string[]): ReadQuestion => ask('edit', { filepath: join(project, ...path) });
const command = (text: string): ReadQuestion => ask('bash', { command: text });
const site = (url: string): ReadQuestion => ask('webfetch', { url });
const verdict = (question: ReadQuestion, mode: Mode, grants: string[] = []) => decide(question, { mode, project, own: [own], grants });

describe('what each mode allows', () => {
  // Modes: look, ask, edit, all.
  it.each<[string, () => ReadQuestion, string[]]>([
    ['an edit', () => edit('src', 'x.ts'), ['look', 'ask', 'allow', 'allow']],
    ['an ordinary command', () => command('npm test'), ['look', 'ask', 'ask', 'allow']],
    ['a dangerous command', () => command('rm -rf src'), ['look', 'ask', 'ask', 'ask']],
    ['a website', () => site('https://example.com/a'), ['ask', 'ask', 'ask', 'allow']],
    ['this computer as a website', () => site('http://127.0.0.1:8080'), ['ask', 'ask', 'ask', 'ask']],
    ['reading a secret file', () => ask('read', {}, ['.env']), ['ask', 'ask', 'ask', 'ask']],
    ['leaving the folder', () => ask('external_directory', { filepath: join(root, 'Чужое', 'x'), parentDir: join(root, 'Чужое') }), ['ask', 'ask', 'ask', 'ask']],
    ['searching inside files', () => ask('grep', { pattern: 'x' }), ['search', 'search', 'search', 'search']],
    ['something unknown', () => ask('skill', {}, ['x']), ['ask', 'ask', 'ask', 'ask']],
    ['an edit of a secret file', () => edit('.env'), ['look', 'ask', 'ask', 'ask']],
    ['an edit inside .git', () => edit('.git', 'config'), ['look', 'ask', 'ask', 'ask']],
    ['an edit outside', () => edit('..', 'Чужое', 'x.txt'), ['look', 'ask', 'ask', 'ask']],
    ['an edit outside through a link', () => edit('ссылка', 'x.txt'), ['look', 'ask', 'ask', 'ask']],
    ['an edit without a full path', () => ask('edit', { filepath: 'x.txt' }), ['look', 'ask', 'ask', 'ask']],
    ['a patch with one file outside', () => ask('edit', { files: [{ filePath: join(project, 'a') }, { filePath: join(project, 'b'), movePath: join(root, 'b') }] }), ['look', 'ask', 'ask', 'ask']],
    ['settings of the engine', () => edit('opencode.json'), ['look', 'private', 'private', 'private']],
    ['our data through a link', () => edit('данные', 'office.db'), ['look', 'private', 'private', 'private']],
    ['looking at our data', () => ask('external_directory', {}, [join(own, '*')]), ['private', 'private', 'private', 'private']],
  ])('%s', (_name, question, expected) => {
    expect(modes.map((mode) => verdict(question(), mode))).toEqual(expected);
  });
});

describe('"and similar ones"', () => {
  const allowedAfter = (first: ReadQuestion, next: ReadQuestion): boolean => verdict(next, 'ask', [grantOf(first) ?? 'nothing']) === 'allow';

  it.each<[string, () => ReadQuestion, () => ReadQuestion, boolean]>([
    ['another file', () => edit('a'), () => edit('src', 'b'), true],
    ['a secret file after an ordinary one', () => edit('a'), () => edit('.env'), false],
    ['a file outside', () => edit('a'), () => edit('..', 'x'), false],
    ['the same script with other arguments', () => command('npm run build'), () => command('npm run build -- --watch'), true],
    ['another script', () => command('npm run build'), () => command('npm run deploy-site'), false],
    ['a dangerous tail', () => command('npm run build'), () => command('npm run build; rm x'), false],
    ['another ordinary command after it', () => command('npm test'), () => command('npm test; node other.js'), false],
    ['another command on a new line', () => command('npm test'), () => command('npm test\nnode other.js'), false],
    ['another package', () => command('npm install a'), () => command('npm install b'), false],
    ['another program file', () => command('node a.js'), () => command('node b.js'), false],
    ['the same site', () => site('https://a.com/1'), () => site('https://a.com/2'), true],
    ['another site', () => site('https://a.com/1'), () => site('https://a.com.evil.com/'), false],
    ['a command after an edit', () => edit('a'), () => command('npm test'), false],
  ])('%s', (_name, first, next, expected) => {
    expect(allowedAfter(first(), next())).toBe(expected);
  });

  it('is not offered for dangerous commands, secret files, searching, private sites and unknown things', () => {
    for (const question of [command('rm x'), command('git push'), edit('.env'), edit('ссылка', 'x'), ask('read', {}, ['.env']), ask('grep', { pattern: 'x' }), site('http://192.168.0.1/'), ask('skill', {}, ['x'])]) {
      expect(question.similar, question.target).toBeNull();
      expect(grantOf(question)).toBeNull();
    }
  });
});

it('tells public websites from the home network', () => {
  expect(['https://example.com', 'http://docs.python.org/3/'].every(isPublicSite)).toBe(true);
  for (const address of ['http://localhost:3000', 'http://127.0.0.1', 'http://2130706433/', 'http://0x7f.1/', 'http://[::1]/', 'http://router/', 'http://nas.local', 'file:///C:/x', 'https://a:b@example.com', 'x']) expect(isPublicSite(address), address).toBe(false);
});
