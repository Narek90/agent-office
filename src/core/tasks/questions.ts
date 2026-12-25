import { basename, isAbsolute, normalize, relative, resolve } from 'node:path';
import type { EngineEvent } from '../../engines/engine';
import type { Question, QuestionKind } from '../../shared/office';
import { inside } from '../folders';
import { dangersOf } from './danger';
import { similarTo } from './decide';

type Asked = Extract<EngineEvent, { type: 'permission' }>;

export interface ReadQuestion extends Question {
  /** Full paths of the files that an edit will touch. */
  files: string[];
  /** The step of the worker that asks. */
  callId: string;
  /** Where a search looks. */
  place: string;
}

const kinds: Record<string, QuestionKind> = {
  edit: 'edit', bash: 'command', webfetch: 'site', websearch: 'site', read: 'secret', grep: 'search', external_directory: 'outside',
};
const longestDiff = 40_000;

export function readQuestion(asked: Asked, project: string): ReadQuestion {
  const { id, action, patterns, details } = asked;
  const kind = kinds[action] ?? 'other';
  const text = (name: string): string => (typeof details[name] === 'string' ? details[name] : '');
  const files = kind === 'edit' ? editedFiles(details) : [];
  const diff = kind === 'edit' ? text('diff') : '';
  const target = {
    edit: () => files.map((file) => shortPath(file, project)).join('\n'),
    command: () => text('command') || patterns.join('\n'),
    site: () => text('url') || patterns.join('\n'),
    secret: () => patterns.map((path) => basename(path)).join('\n'),
    search: () => text('pattern') || patterns.join('\n'),
    outside: () => text('filepath') || text('parentDir') || patterns.join('\n'),
    other: () => [action, ...patterns].join('\n'),
  }[kind]();
  const dangers = kind === 'command' ? dangersOf(target, project) : [];
  return {
    id, kind, target, files, dangers, similar: similarTo({ kind, target, files, dangers }, project), why: '', callId: asked.callId ?? id,
    place: resolve(project, text('path')), diff: diff.slice(0, longestDiff), diffCut: diff.length > longestDiff,
  };
}

/** One file for ordinary edits, several for a patch; a moved file also has a new place. */
function editedFiles(details: Record<string, unknown>): string[] {
  const listed = Array.isArray(details['files']) ? details['files'] as unknown[] : [{ filePath: details['filepath'] }];
  const paths = listed.flatMap((item) => {
    const { filePath, movePath } = (item ?? {}) as { filePath?: unknown; movePath?: unknown };
    // Without a full path the file cannot be copied, so the whole edit has to be refused.
    if (typeof filePath !== 'string' || !isAbsolute(filePath)) return [''];
    return typeof movePath === 'string' ? [filePath, movePath] : [filePath];
  });
  return paths.length === 0 || paths.some((path) => !isAbsolute(path)) ? [] : [...new Set(paths.map((path) => normalize(path)))];
}

export function shortPath(path: string, project: string): string {
  if (!isAbsolute(path) || !inside(path, project)) return path;
  return relative(project, path) || '.';
}

/** What to show for a step of the worker. File contents never get here. */
export function targetOf(input: Record<string, unknown>, project: string): string {
  for (const name of ['filePath', 'path', 'command', 'url', 'pattern', 'query', 'name']) {
    const value = input[name];
    if (typeof value === 'string' && value !== '') return shortPath(value, project).slice(0, 300);
  }
  const patch = input['patchText'];
  if (typeof patch !== 'string') return '';
  return [...patch.matchAll(/^\*\*\* (?:Add|Update|Delete) File: (.+)$/gm)].map((found) => found[1]?.trim()).join(', ').slice(0, 300);
}
