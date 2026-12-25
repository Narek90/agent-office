import { isAbsolute, resolve } from 'node:path';
import type { Mode } from '../../shared/office';
import { inside, realPlace } from '../folders';
import type { ReadQuestion } from './questions';
import { isSecretFile } from './secrets';

/**
 * "look" and "private" are refusals without asking: the first is a rule of the worker, the second of the program.
 * "search" is allowed only when there is nothing secret to find.
 */
export type Verdict = 'allow' | 'ask' | 'search' | 'look' | 'private';

export interface Rules {
  mode: Mode;
  project: string;
  /** Our own data. */
  own: readonly string[];
  /** What was allowed with "and similar ones" in this task. */
  grants: readonly string[];
}

/** The only place that decides whether an action of a worker needs the person. */
export function decide(question: ReadQuestion, { mode, project, own, grants }: Rules): Verdict {
  const { kind, files, dangers, target } = question;
  if (mode === 'look' && (kind === 'edit' || kind === 'command')) return 'look';
  const places = files.map(realPlace);
  // These files would run code in the engine without any question.
  if ([...files, ...places].some((file) => /(^|[\\/])(\.opencode([\\/]|$)|opencode\.jsonc?$)/i.test(file))) return 'private';
  const touched = kind === 'outside' ? target.split('\n').filter(isAbsolute).map((path) => realPlace(path.replace(/[\\/]\*+$/, ''))) : places;
  if (touched.some((path) => own.some((folder) => inside(path, folder) || inside(folder, path)))) return 'private';

  switch (kind) {
    case 'edit': {
      const ordinary = files.length > 0 && places.every((path) => inside(path, project) && !isSecretFile(path) && !/[\\/]\.git([\\/]|$)/i.test(path));
      return ordinary && (mode === 'edit' || mode === 'all' || grants.includes('edit')) ? 'allow' : 'ask';
    }
    case 'command':
      return dangers.length === 0 && (mode === 'all' || granted(question, grants)) ? 'allow' : 'ask';
    case 'site':
      return (mode === 'all' && isPublicSite(target)) || granted(question, grants) ? 'allow' : 'ask';
    case 'outside':
      return granted(question, grants) ? 'allow' : 'ask';
    case 'search':
      return 'search';
    case 'secret':
    case 'other':
      return 'ask';
  }
}

/** The name under which "and similar ones" is remembered, or null when it must not be offered. */
export function grantOf({ kind, similar }: Pick<ReadQuestion, 'kind' | 'similar'>): string | null {
  if (similar === null) return null;
  if (kind === 'edit') return 'edit';
  // In commands -c and -C can mean different things.
  return `${kind}:${kind === 'command' ? similar : similar.toLowerCase()}`;
}

function granted(question: ReadQuestion, grants: readonly string[]): boolean {
  const grant = grantOf(question);
  return grant !== null && grants.includes(grant);
}

/** What "similar" means for a question. The person sees exactly this. */
export function similarTo({ kind, target, dangers, files }: Pick<ReadQuestion, 'kind' | 'target' | 'dangers' | 'files'>, project: string): string | null {
  switch (kind) {
    case 'edit':
      return files.length > 0 && files.map(realPlace).every((path) => inside(path, project) && !isSecretFile(path) && !/[\\/]\.git([\\/]|$)/i.test(path)) ? project : null;
    case 'command':
      return dangers.length === 0 ? beginning(target) : null;
    case 'site': {
      const site = parseSite(target);
      return site && isPublicSite(target) ? site.host : null;
    }
    case 'outside':
      return target.includes('\n') || !isAbsolute(target) ? null : resolve(target.replace(/[\\/]\*+$/, ''));
    default:
      return null;
  }
}

/**
 * The words that say what a command does: "npm run build", "git status". Several commands in one, and
 * programs that we do not know, are similar only to themselves.
 */
function beginning(command: string): string {
  const text = command.trim();
  const words = text.split(/\s+/);
  const [program = '', action = '', name = ''] = words;
  // A new line begins another command, so only spaces may stand between the words.
  if (!/^[\w \t./\\:=@,+-]+$/.test(text)) return text;
  if (/^(npm|pnpm|yarn)$/i.test(program)) {
    if (/^(run|run-script)$/i.test(action) && /^\w/.test(name)) return `${program} ${action} ${name}`;
    return /^(test|t|ls|list|outdated)$/i.test(action) ? `${program} ${action}` : text;
  }
  if (/^git$/i.test(program) && /^(status|log|diff|show|add|commit|blame)$/i.test(action)) return `${program} ${action}`;
  if (/^dotnet$/i.test(program) && /^(build|test)$/i.test(action)) return `${program} ${action}`;
  return text;
}

function parseSite(address: string): URL | null {
  try {
    return new URL(address);
  } catch {
    return null;
  }
}

/** Not this computer and not the home or work network, where a request could switch something. */
export function isPublicSite(address: string): boolean {
  const site = parseSite(address);
  if (!site || !/^https?:$/.test(site.protocol) || site.username || site.password) return false;
  const host = site.hostname.replace(/\.$/, '');
  return host.includes('.') && !/^[\d.]+$/.test(host) && !host.startsWith('[') && !/\.(local|localhost|internal|lan|home|corp|test|arpa)$/i.test(host);
}
