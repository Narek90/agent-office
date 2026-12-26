import { SessionLostError, type EngineEvent } from '../../engines/engine';
import { UnsafeFolderError } from '../../engines/folder-guard';
import type { Reason } from '../../shared/office';
import { FolderError } from '../folders';

export class TaskError extends Error {
  constructor(readonly reason: Reason) {
    super(reason);
  }
}

/** Turns an error of the model service into something the person can act on. */
export function modelReason({ statusCode, message }: Pick<Extract<EngineEvent, { type: 'error' }>, 'statusCode' | 'message'>): Reason {
  if (statusCode === 402 || /credit balance|insufficient (credit|fund|balance|quota)|exceeded your current quota|reached your specified .*usage limits/i.test(message)) return 'no-money';
  if (/key could not be read/i.test(message)) return 'key-unreadable';
  if (/model service is not reachable/i.test(message)) return 'no-internet';
  switch (statusCode) {
    case 401: return 'key-refused';
    case 403: return 'key-forbidden';
    case 404: return 'model-wrong';
    case 429: return 'busy';
    default: return statusCode !== undefined && statusCode >= 500 ? 'service-down' : 'model-error';
  }
}

/** Why a task could not even start. */
export function startReason(error: unknown): Reason {
  if (error instanceof TaskError) return error.reason;
  if (error instanceof UnsafeFolderError) return 'folder-unsafe';
  if (error instanceof FolderError) return error.problem === 'folder-unsafe' ? 'folder-unsafe' : 'folder-missing';
  return 'engine-failed';
}

export const isLost = (error: unknown): boolean => error instanceof SessionLostError;
