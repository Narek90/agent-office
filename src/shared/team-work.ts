import type { HrProblem } from './hr';
import type { OfficeProblem } from './office';

/** One part of a plan, as the lead offers it and the person changes it. */
export interface TeamPart {
  workerId: string;
  title: string;
  text: string;
  /** May go on at the same time as the part before it. It happens only when both only read. */
  together: boolean;
}

/** After the parts the lead checks, the workers repair what was found, and the lead looks once more. No more circles: they cost money. */
export type StepKind = 'part' | 'check' | 'fix' | 'final';

export interface TeamStep extends TeamPart {
  kind: StepKind;
  /** Null until its turn comes. */
  taskId: string | null;
  /** The person decided to go on without it. */
  skipped: boolean;
}

/** One big task for several workers in one folder. */
export interface TeamWork {
  id: string;
  title: string;
  text: string;
  projectId: string;
  leadId: string;
  steps: TeamStep[];
  /** "paused" waits for the decision of the person. */
  state: 'working' | 'paused' | 'stopped' | 'done';
  /** Why it waits, when it is not because of one of its tasks. */
  problem: OfficeProblem | null;
  /** US dollars for the whole work; null means no limit of its own. */
  limit: number | null;
  /** Dollars it had used when the person last let it go on: the limit counts from there. */
  usedBefore: number;
  createdAt: string;
  endedAt: string | null;
}

export interface PlanRequest { projectId: string; leadId: string; workerIds: string[]; text: string }
export type PlanResult = { ok: true; parts: TeamPart[] } | { ok: false; problem: HrProblem } | { ok: false; problem: null };
export interface TeamDraft { projectId: string; leadId: string; text: string; parts: TeamPart[]; limit: number | null }

export const mostParts = 12;
export const longestTitle = 100;
export const longestPart = 5_000;
export const defaultTeamLimit = 1;
/** The spending of plans is kept under this name, where tasks have their own. */
export const planning = 'planning';
