import { join } from 'node:path';

/**
 * Where the app keeps its data. A copy started from the source code has its own folder:
 * otherwise it would share data and the single-copy lock with an installed program.
 * Returns null when the default folder is right.
 */
export function chooseDataFolder(packaged: boolean, appData: string, testFolder: string | undefined): string | null {
  if (packaged) return null;
  return testFolder ? testFolder : join(appData, 'Agent Office Dev');
}
