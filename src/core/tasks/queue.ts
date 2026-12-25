import type { Wait } from '../../shared/office';
import { overlap } from '../folders';

export interface Place {
  id: string;
  path: string;
  /** Only one worker at a time may change a folder; any number may read it. */
  writes: boolean;
}

/**
 * Says for each queued task whether it starts now (null) or what it waits for. The order is kept inside
 * one folder: a task that waits also holds its place, but tasks for other folders may overtake it.
 */
export function planQueue(running: readonly Place[], queued: readonly Place[], limit: number): Map<string, Wait | null> {
  const plan = new Map<string, Wait | null>();
  const ahead = [...running];
  let free = limit - running.length;
  for (const place of queued) {
    const blocker = place.writes ? ahead.find((other) => other.writes && overlap(other.path, place.path)) : undefined;
    if (blocker) plan.set(place.id, { kind: 'folder', taskId: blocker.id });
    else if (free <= 0) plan.set(place.id, { kind: 'limit' });
    else {
      plan.set(place.id, null);
      free--;
    }
    ahead.push(place);
  }
  return plan;
}
