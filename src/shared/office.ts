import type { Problem } from './connections';

export const roles = ['programmer', 'reviewer', 'tester', 'writer', 'researcher', 'custom'] as const;
export type Role = (typeof roles)[number];

/** "look" never changes anything, so it does not need the folder for itself. */
export const modes = ['look', 'ask'] as const;
export type Mode = (typeof modes)[number];

export interface Worker {
  id: string;
  name: string;
  role: Role;
  instruction: string;
  connectionId: string;
  modelId: string;
  mode: Mode;
  /** Kept with the history, and can be taken back. */
  fired: boolean;
}

/** Without an id it is a new worker. */
export interface WorkerDraft extends Omit<Worker, 'id' | 'fired'> { id: string | null }

export interface Project {
  id: string;
  name: string;
  path: string;
  removed: boolean;
}

export type TaskState = 'queued' | 'starting' | 'working' | 'waiting' | 'done' | 'stopped' | 'error';

/** Why a task stopped or failed; problems of the model service have the same words as in connections. */
export type Reason = Problem
  | 'by-you' | 'fired' | 'project-removed' | 'app-closed' | 'engine-crashed'
  | 'engine-failed' | 'no-model' | 'folder-missing' | 'folder-unsafe' | 'model-error';

export interface Task {
  id: string;
  workerId: string;
  projectId: string;
  title: string;
  state: TaskState;
  reason: Reason | null;
  /** What the model service said, when we have no better words. */
  detail: string;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
}

export type QuestionKind = 'edit' | 'command' | 'site' | 'secret' | 'search' | 'outside' | 'other';

export interface Question {
  id: string;
  kind: QuestionKind;
  /** Files, the whole command, an address and so on, one for each line. */
  target: string;
  /** What will change in the files. */
  diff: string;
  diffCut: boolean;
}

/** Why a queued task has not started yet. */
export type Wait = { kind: 'folder'; taskId: string } | { kind: 'limit' } | { kind: 'engine' };

export interface TaskView extends Task {
  wait: Wait | null;
  questions: Question[];
  /** What the worker is doing now. */
  action: { tool: string; target: string } | null;
  /** The service does not answer and the engine tries again. */
  retry: number | null;
}

/** One line of the conversation or of the work log. */
export type Entry =
  | { key: string; at: string; kind: 'you' | 'worker'; text: string }
  | { key: string; at: string; kind: 'action'; tool: string; target: string; status: 'pending' | 'running' | 'completed' | 'error' }
  | { key: string; at: string; kind: 'answer'; question: QuestionKind; target: string; answer: 'yes' | 'no' | 'not-allowed' | 'no-copy' };

export interface OfficeView {
  workers: Worker[];
  projects: Project[];
  /** New ones first. */
  tasks: TaskView[];
  limit: number;
}

export interface TaskDetails { task: TaskView; entries: Entry[] }

export type OfficeProblem = 'not-saved' | 'worker-name' | 'worker-model' | 'worker-fired' | 'task-text' | 'task-folder' | 'project-removed'
  | 'folder-already' | 'folder-missing' | 'folder-unsafe' | 'folder-disk' | 'folder-home' | 'folder-system' | 'unexpected';

export type OfficeResult = { ok: true; id: string } | { ok: false; problem: OfficeProblem };

export const DEFAULT_LIMIT = 3;
export const MAX_LIMIT = 10;
export const isLimit = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= MAX_LIMIT;

export const activeStates: readonly TaskState[] = ['starting', 'working', 'waiting'];
export const isActive = ({ state }: { state: TaskState }): boolean => activeStates.includes(state);
export const isEnded = ({ state }: { state: TaskState }): boolean => state === 'done' || state === 'stopped' || state === 'error';
/** Stopped by a crash or by closing the program, not by the person. */
export const isInterrupted = ({ state, reason }: Pick<Task, 'state' | 'reason'>): boolean =>
  state === 'stopped' && (reason === 'app-closed' || reason === 'engine-crashed');
