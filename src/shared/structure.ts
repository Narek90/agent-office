/** Who is who in the company. A worker of an older version has no rank and counts as a specialist. */
export const ranks = ['director', 'manager', 'specialist'] as const;
export type Rank = (typeof ranks)[number];

/** The place of one worker: its rank and who oversees it. */
export interface StaffPlace { workerId: string; rank: Rank; managerId: string | null }

/** Stands for the worker who is not hired yet and has no id. */
export const newcomer = 'new';

interface Member { id: string; fired: boolean; rank?: Rank; managerId?: string | null }
/** Everybody who works now. */
export const placesOf = (workers: readonly Member[]): StaffPlace[] =>
  workers.filter(({ fired }) => !fired).map(({ id, rank, managerId }) => ({ workerId: id, rank: rank ?? 'specialist', managerId: managerId ?? null }));

/** Everybody above this worker, the nearest one first. Stops when it comes to the same person again. */
export function above(id: string, places: readonly StaffPlace[]): string[] {
  const found: string[] = [];
  for (let next = managerOf(id, places); next !== null && !found.includes(next); next = managerOf(next, places)) found.push(next);
  return found;
}
const managerOf = (id: string, places: readonly StaffPlace[]): string | null => places.find(({ workerId }) => workerId === id)?.managerId ?? null;

/** Every manager works here, and nobody is above themselves. */
export const isSound = (places: readonly StaffPlace[]): boolean => places.every(({ workerId, managerId }) => (
  (managerId === null || places.some((place) => place.workerId === managerId)) && !above(workerId, places).includes(workerId)));

/** The one who oversees the most people, also through others. Null when nobody oversees anybody. */
export function headOf(places: readonly StaffPlace[]): string | null {
  const under = (id: string): number => places.filter(({ workerId }) => above(workerId, places).includes(id)).length;
  const best = places.map(({ workerId }) => ({ workerId, count: under(workerId) })).sort((a, b) => b.count - a.count)[0];
  return best && best.count > 0 ? best.workerId : null;
}
