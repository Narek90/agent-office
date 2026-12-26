import type { Level } from './connections';
import type { Mode, OfficeProblem, Reason } from './office';
import type { Rank, StaffPlace } from './structure';

/** What the HR agent offers for a position. The person reads and changes it before hiring. */
export interface HrProposal {
  position: string;
  summary: string;
  /** What a worker on a computer cannot do in this profession. Empty when there is nothing to warn about. */
  limits: string;
  /** Kinds of professionals that were compared, and what was taken from each. */
  compared: { name: string; text: string }[];
  /** Tools, technologies and methods, each with a reason. */
  stack: { name: string; text: string }[];
  instruction: string;
  /** Never "all": such freedom is given only by the person. */
  mode: Exclude<Mode, 'all'>;
  level: Level;
  /** Its place in the company. */
  rank: Rank;
  managerId: string | null;
  /** Why this one oversees it, in plain words. */
  why: string;
  /** The whole company with the new worker in it, who is called "newcomer" there. */
  company: StaffPlace[];
}

export interface HrRequest { position: string; connectionId: string; modelId: string }

/** "no-answer": the model has answered, but not with a proposal. */
export type HrProblem = Reason | OfficeProblem | 'position' | 'no-answer';
export type HrResult = { ok: true; proposal: HrProposal } | { ok: false; problem: HrProblem } | { ok: false; problem: null };

/** The same as in the field of the window. */
export const longestPosition = 100;
/** Its spending is kept under this name, where tasks have their own. */
export const hiring = 'hiring';
