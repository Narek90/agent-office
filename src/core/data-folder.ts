import { join } from 'node:path';

/**
 * Where the app keeps its data. A copy started from the source code has its own folder:
 * otherwise it would share data and the single-copy lock with an installed program.
 * The name does not depend on the language and differs from "Agent Office": an older program has its data there.
 */
export function chooseDataFolder(packaged: boolean, appData: string, testFolder: string | undefined): string {
  if (packaged) return join(appData, 'Office of Agents');
  return testFolder ? testFolder : join(appData, 'Agent Office Dev');
}
