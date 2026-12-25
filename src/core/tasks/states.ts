import type { TaskState } from '../../shared/office';

/** The only place that says how a task may move from one state to another. */
const next: Record<TaskState, readonly TaskState[]> = {
  queued: ['starting', 'stopped'],
  starting: ['working', 'waiting', 'done', 'stopped', 'error'],
  working: ['waiting', 'done', 'stopped', 'error'],
  waiting: ['working', 'done', 'stopped', 'error'],
  // An ended task goes back to the queue when the conversation continues.
  done: ['queued'],
  stopped: ['queued'],
  error: ['queued'],
};

export const canMove = (from: TaskState, to: TaskState): boolean => next[from].includes(to);

export function assertMove(from: TaskState, to: TaskState): void {
  if (!canMove(from, to)) throw new Error(`A task cannot go from "${from}" to "${to}"`);
}
