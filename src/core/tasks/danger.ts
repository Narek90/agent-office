import { isAbsolute } from 'node:path';
import type { Danger } from '../../shared/office';
import { inside } from '../folders';
import { mentionsSecret } from './secrets';

/** A program or a command of PowerShell wherever it stands. */
const word = (...names: string[]): RegExp => new RegExp(`(?<![\\w.-])(${names.join('|')})(\\.exe|\\.cmd|\\.bat)?(?![\\w-])`, 'i');
/** Short words that are also ordinary ones count only where a command begins. */
const first = (...names: string[]): RegExp => new RegExp(`(^|[;|&({\\n]|\\bstart |\\bsudo )\\s*(${names.join('|')})(\\.exe|\\.com)?(?=\\s|$|[;|&)}])`, 'i');
const git = (...actions: string[]): RegExp => new RegExp(`(?<![\\w.-])git(\\.exe)?\\b[^;|&\\n]*\\s(${actions.join('|')})(?![\\w-])`, 'i');

const rules: [Danger, RegExp][] = [
  ['delete', word('remove-item', 'rm', 'del', 'erase', 'rd', 'rmdir', 'unlink', 'rimraf', 'del-cli', 'sdelete', 'clear-content', 'clear-item', 'clear-recyclebin', 'remove-itemproperty')],
  ['delete', first('ri', 'clc', 'cli')],
  ['delete', /::delete\b|\.delete\(|rmtree|\brmsync\b|\bunlinksync\b|\bfs\.rm\b|\s-delete\b|\/mir\b|\/purge\b|\s\/mov(e)?\b/i],
  ['delete', git('clean', 'reset', 'restore', 'checkout', 'switch', 'rebase', 'filter-branch', 'gc', 'prune', 'rm', 'stash')],
  ['delete', /\bgit\b[^;|&\n]*\s(branch|tag|worktree)\s[^;|&\n]*(-d|--delete|remove|-f|--force)\b/i],
  ['send', git('push', 'remote', 'send-email')],
  ['send', word('invoke-webrequest', 'invoke-restmethod', 'iwr', 'irm', 'curl', 'wget', 'start-bitstransfer', 'bitsadmin', 'scp', 'sftp', 'ssh', 'ftp', 'rsync', 'rclone', 'send-mailmessage', 'nc', 'ncat', 'telnet', 'gh', 'aws', 'az', 'gcloud', 'kubectl', 'vercel', 'netlify', 'firebase', 'heroku', 'surge')],
  ['send', /\b(npm|pnpm|yarn|cargo|gem|twine|dotnet\s+nuget|docker|poetry)\b[^;|&\n]*\s(publish|unpublish|upload|push|deploy|login)\b/i],
  ['send', /net\.(webclient|http|sockets)|webrequest|httpclient|downloadstring|downloadfile|\\\\[\w.-]+\\/i],
  ['system', word('reg', 'regedit', 'schtasks', 'taskkill', 'stop-process', 'spps', 'shutdown', 'restart-computer', 'stop-computer', 'set-executionpolicy', 'takeown', 'icacls', 'cacls', 'set-acl', 'diskpart', 'bcdedit', 'vssadmin', 'wbadmin', 'cipher', 'fsutil', 'runas', 'setx', 'winget', 'choco', 'scoop', 'msiexec', 'install-module', 'install-package', 'wmic', 'wevtutil', 'netsh', 'format-volume', 'clear-disk', 'initialize-disk', 'remove-partition', 'attrib', 'mklink')],
  ['system', word('(new|set|stop|start|restart|remove|suspend)-service', '\\w+-scheduledtask\\w*', '\\w+-netfirewall\\w*', '\\w+-mppreference', '\\w+-localuser', '\\w+-localgroup\\w*', 'invoke-cimmethod', 'invoke-wmimethod', 'set-wmiinstance')],
  ['system', first('net', 'net1', 'sc', 'at', 'format', 'kill')],
  ['system', /\b(hklm|hkcu|hkcr|hku|registry):|setenvironmentvariable|-verb\s+runas|\bnpm\b[^;|&\n]*\s(-g|--global|--location[= ]global)\b|\bgit\b[^;|&\n]*\s--(global|system)\b/i],
  // The words of the command do not show what will really happen.
  ['hidden', word('invoke-expression', 'iex', 'invoke-command', 'icm', 'start-process', 'saps', 'start-job', 'start-threadjob', 'add-type', 'new-object', 'set-alias', 'new-alias', 'powershell', 'powershell_ise', 'pwsh', 'cmd', 'bash', 'sh', 'wsl', 'wscript', 'cscript', 'mshta', 'rundll32', 'regsvr32', 'certutil', 'msbuild', 'installutil', 'forfiles', 'explorer')],
  ['hidden', first('sal', 'nal', 'start', 'sajb')],
  ['hidden', /frombase64|scriptblock|invokecommand|\.invoke\(|\[char\]|\[convert\]|\[system\.|\[reflection|\[runtime|-join\b|-enc\w*\s|\$executioncontext/i],
  ['hidden', /(^|[;|&({\n=]|\s)[&.]\s*[$("'{%]/],
  ['hidden', /\b(node|bun|deno|python\d?|py|perl|ruby|php)(\.exe)?\b[^;|&\n]*\s(-e|-c|-p|-r|--eval|--print|eval|-)(\s|$|["'])/i],
  // These files make the engine run code without a question.
  ['hidden', /\.opencode|opencode\.jsonc?|\.git[\\/](hooks|config)|core\.hookspath|core\.fsmonitor/i],
];

/**
 * What can go wrong with a command. It looks at words only, so it can be mistaken in both directions:
 * a script written earlier can do anything. That is why the text of a command is never hidden.
 */
export function dangersOf(command: string, project: string): Danger[] {
  // PowerShell takes long dashes for short ones, and drops these marks inside a word: r`m, r''m.
  const dashes = command.replace(/[\u2012-\u2015\u2212]/g, '-');
  const plain = dashes.replace(/[`^]|(?<=\w)(''|"")(?=\w)/g, '');
  const bare = plain.replace(/["']/g, '');
  const found = new Set<Danger>();
  for (const [danger, rule] of rules) if ([dashes, plain, bare].some((text) => rule.test(text))) found.add(danger);
  if (/\w[`^]\w|\w(''|"")\w|\w['"]\s*\+\s*['"]\w/.test(dashes)) found.add('hidden');
  if (mentionsSecret(plain) || mentionsSecret(bare)) found.add('secret');
  if (leavesFolder(plain, project)) found.add('outside');
  return [...found];
}

function leavesFolder(command: string, project: string): boolean {
  if (/(^|[\s"'=(,;\\/])\.\.([\\/\s"'),;]|$)|(^|[\s"'=(,])~([\\/\s"']|$)|\$home\b|\$pshome|\$profile\b|(\$env:|%)(userprofile|homepath|homedrive|appdata|localappdata|programdata|programfiles|systemroot|windir|temp|tmp|public|onedrive)|getfolderpath|gettemp/i.test(command)) return true;
  if (/(^|[\s"'=(,])[\\/]{2}[\w.?-]/.test(command) || /(^|\s)\w+:[^\\/\s]*\\/i.test(command.replace(/\b[a-z]:/gi, ''))) return true;
  // From the root of the disk: \Users\x or /Users/x, but not a switch such as /c.
  if (/(^|[\s"'=(,])(\\\w|\/\w+\/)/.test(command)) return true;
  // A full path may have spaces when it is in quotes.
  const paths = [...command.matchAll(/(["'])([a-z]:.*?)\1/gi)].map((match) => match[2] ?? '');
  for (const match of command.replace(/(["'])[a-z]:.*?\1/gi, ' ').matchAll(/(?<![\w])([a-z]:[\\/][^\s"'|;,)<>]*|[a-z]:(?=\s|$))/gi)) paths.push(match[1] ?? '');
  return paths.some((path) => !isAbsolute(path) || !inside(path, project));
}
