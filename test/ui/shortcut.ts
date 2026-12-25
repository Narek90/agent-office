import { existsSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

/** Electron adds itself to the Start menu before the first message of Windows. Tests take away only what they added. */
export default function keepStartMenu(): (() => void) | undefined {
  const programs = process.env['APPDATA'];
  if (programs === undefined) return undefined;
  const shortcut = join(programs, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Electron.lnk');
  if (existsSync(shortcut)) return undefined;
  return () => { if (existsSync(shortcut)) unlinkSync(shortcut); };
}
