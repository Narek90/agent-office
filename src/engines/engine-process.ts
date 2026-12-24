import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const system = (name: string): string => join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', name);

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() => {
        if (address && typeof address === 'object') resolve(address.port);
        else reject(new Error('No free port'));
      });
    });
  });
}

/** Ends the process together with everything it started, for example a running command. */
export async function killTree(pid: number): Promise<void> {
  await run(system('taskkill.exe'), ['/PID', String(pid), '/T', '/F'], { windowsHide: true }).catch(() => undefined);
}

export function waitForExit(child: ChildProcess, timeout: number): Promise<boolean> {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => { resolve(false); }, timeout);
    child.once('exit', () => { clearTimeout(timer); resolve(true); });
  });
}

export interface EngineProcessOptions { program: string; port: number; folder: string; environment: Record<string, string> }

export function startEngineProcess(options: EngineProcessOptions): ChildProcess {
  mkdirSync(options.folder, { recursive: true });
  const child = spawn(options.program, ['serve', '--hostname', '127.0.0.1', '--port', String(options.port)], {
    cwd: options.folder, env: options.environment, windowsHide: true, stdio: 'ignore',
  });
  if (child.pid !== undefined) {
    writeFileSync(join(options.folder, 'engine.pid'), JSON.stringify({ pid: child.pid, port: options.port }));
  }
  return child;
}

/**
 * If the program itself was killed, its engine is still running. Ends that engine, but only after
 * checking that the process really is ours: numbers are reused, and other copies may be running.
 */
export async function endLeftoverEngine(folder: string, program: string): Promise<void> {
  const file = join(folder, 'engine.pid');
  let saved: { pid?: unknown; port?: unknown };
  try {
    saved = JSON.parse(readFileSync(file, 'utf8')) as typeof saved;
  } catch {
    return;
  }
  if (Number.isSafeInteger(saved.pid) && Number.isSafeInteger(saved.port)) {
    const pid = Number(saved.pid);
    const { stdout } = await run(system('WindowsPowerShell\\v1.0\\powershell.exe'), [
      '-NoProfile', '-NonInteractive', '-Command',
      `[Console]::OutputEncoding=[Text.Encoding]::UTF8; $p=Get-CimInstance Win32_Process -Filter 'ProcessId=${String(pid)}'; if($p){$p.ExecutablePath; $p.CommandLine}`,
    ], { windowsHide: true, timeout: 15_000 }).catch(() => ({ stdout: '' }));
    const [path = '', command = ''] = stdout.split(/\r?\n/);
    if (path.toLowerCase() === program.toLowerCase() && command.trimEnd().endsWith(`--port ${String(Number(saved.port))}`)) {
      await killTree(pid);
    }
  }
  forgetEngine(folder);
}

export function forgetEngine(folder: string): void {
  try {
    unlinkSync(join(folder, 'engine.pid'));
  } catch {
    // There is nothing to forget.
  }
}
