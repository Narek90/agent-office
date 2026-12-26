import type { Problem } from './connections';
import type { DaySpent, SpendingLimits } from './spending';
import type { Rank, StaffPlace } from './structure';
import type { TeamWork } from './team-work';

export const roles = ['programmer', 'reviewer', 'tester', 'writer', 'researcher', 'custom'] as const;
export type Role = (typeof roles)[number];

/** "look" never changes anything, so it does not need the folder for itself. */
export const modes = ['look', 'ask', 'edit', 'all'] as const;
export type Mode = (typeof modes)[number];

export interface Worker {
  id: string;
  name: string;
  role: Role;
  /** The name of the person's own role. Workers of older versions have none. */
  position?: string;
  instruction: string;
  connectionId: string;
  modelId: string;
  mode: Mode;
  /** Kept with the history, and can be taken back. */
  fired: boolean;
  /** Workers of older versions have neither. */
  rank?: Rank;
  /** Who oversees its work. */
  managerId?: string | null;
}

/** Without an id it is a new worker. */
export interface WorkerDraft extends Omit<Worker, 'id' | 'fired'> {
  id: string | null;
  /** New places of the others, which the person has accepted together with this worker. "newcomer" is this worker. */
  others?: StaffPlace[];
}

export interface Project {
  id: string;
  name: string;
  path: string;
  removed: boolean;
}

export type TaskState = 'queued' | 'starting' | 'working' | 'waiting' | 'done' | 'stopped' | 'error';

/** Why a task stopped or failed; problems of the model service have the same words as in connections. */
export type Reason = Problem
  | 'day-limit' | 'task-limit' | 'team-limit' | 'by-you' | 'fired' | 'project-removed' | 'app-closed' | 'engine-crashed'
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
  /** The work of a team that this task is a part of. */
  teamId?: string;
}

export type QuestionKind = 'edit' | 'command' | 'site' | 'secret' | 'search' | 'outside' | 'other';

/** Why a command is dangerous. */
export type Danger = 'delete' | 'send' | 'system' | 'secret' | 'outside' | 'hidden';

/** "similar" is for the whole task, and only when the question offers it. */
export const decisions = ['once', 'similar', 'no'] as const;
export type Decision = (typeof decisions)[number];

export interface Question {
  id: string;
  kind: QuestionKind;
  /** Files, the whole command, an address and so on, one for each line. */
  target: string;
  /** What will change in the files. */
  diff: string;
  diffCut: boolean;
  /** Not empty: the answer "and similar ones" is impossible. */
  dangers: Danger[];
  /** What "similar" would mean: the beginning of a command, a website, a folder. Null when it is not offered. */
  similar: string | null;
  /** How the worker explains the command. These are the words of a model, not of the program. */
  why: string;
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
  /** What it has used, day by day. */
  spent: DaySpent[];
  /** Tokens since the person last let it work; the limit of one task is about them. */
  portion: number;
}

/** One line of the conversation or of the work log. */
export type Entry =
  | { key: string; at: string; kind: 'you' | 'worker'; text: string }
  | { key: string; at: string; kind: 'action'; tool: string; target: string; status: 'pending' | 'running' | 'completed' | 'error' }
  | { key: string; at: string; kind: 'answer'; question: QuestionKind; target: string; answer: 'yes' | 'similar' | 'no' | 'not-allowed' | 'no-copy' }
  | { key: string; at: string; kind: 'undone'; files: string[] };

/** A file that the edits of a task have changed. Commands are not here: nobody knows what they did. */
export interface FileChange {
  /** Full path, also the name of the file in requests. */
  path: string;
  /** Path inside the project. */
  name: string;
  kind: 'new' | 'changed' | 'deleted';
  /**
   * "ready" can be undone; "same" is already as before the task; "conflict" was changed by somebody else later,
   * or the program cannot be sure; "no-copy" means that our copy has disappeared.
   */
  state: 'ready' | 'same' | 'conflict' | 'no-copy';
}

export type UndoResult = { ok: true; left: number } | { ok: false; problem: OfficeProblem };

export interface OfficeView {
  workers: Worker[];
  projects: Project[];
  /** New ones first. */
  tasks: TaskView[];
  limit: number;
  spendingLimits: SpendingLimits;
  /** What the HR agent has used, day by day. */
  hiring: DaySpent[];
  /** The same for the plans of teams. */
  planning: DaySpent[];
  /** New ones first. */
  teams: TeamWork[];
}

export interface TaskDetails { task: TaskView; entries: Entry[] }

export type OfficeProblem = 'not-saved' | 'day-limit' | 'worker-name' | 'worker-manager' | 'worker-model' | 'worker-fired' | 'task-text' | 'task-folder' | 'project-removed'
  | 'undo-running' | 'undo-busy' | 'undo-failed' | 'team-limit' | 'team-workers' | 'team-part' | 'folder-already' | 'folder-missing' | 'folder-unsafe' | 'folder-disk' | 'folder-home' | 'folder-system' | 'unexpected';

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
