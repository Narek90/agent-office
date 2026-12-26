import type { ConnectionResult, ConnectionView, NewConnection, PageName } from './connections';
import type { HrRequest, HrResult } from './hr';
import type { Decision, FileChange, OfficeResult, OfficeView, TaskDetails, UndoResult, WorkerDraft } from './office';
import type { Notifications, Theme } from './settings';
import type { SpendingLimits } from './spending';
import type { PlanRequest, PlanResult, TeamDraft } from './team-work';
import type { Language } from './texts';
import type { UpdateState } from './updates';

export interface AppInfo {
  version: string;
  language: Language;
  theme: Theme;
  notifications: Notifications;
}

/** The complete list of what the window may ask the main process to do. Keys go in and never come back. */
export interface OfficeApi {
  getAppInfo(): Promise<AppInfo>;
  setLanguage(language: Language): Promise<void>;
  listConnections(): Promise<ConnectionView[]>;
  addConnection(request: NewConnection): Promise<ConnectionResult>;
  replaceKey(request: { id: string; key: string }): Promise<ConnectionResult>;
  checkConnection(id: string): Promise<ConnectionResult>;
  removeConnection(id: string): Promise<ConnectionResult>;
  /** Opens one of the known pages in the browser. */
  openPage(page: PageName): Promise<void>;
  getOffice(): Promise<OfficeView>;
  getTask(id: string): Promise<TaskDetails | null>;
  saveWorker(draft: WorkerDraft): Promise<OfficeResult>;
  /** Asks a model once for the best worker for a position. A new request takes the place of an older one. */
  askHr(request: HrRequest): Promise<HrResult>;
  /** Asks the lead's model how to split a task. Nothing starts from it. */
  planTeam(request: PlanRequest): Promise<PlanResult>;
  /** Stops the request of askHr or planTeam. */
  cancelAsking(): Promise<void>;
  /** Starts the plan that the person has approved. */
  startTeam(draft: TeamDraft): Promise<OfficeResult>;
  /** Goes on after a pause: with the failed parts again, or without them. */
  resumeTeam(request: { id: string; skip: boolean }): Promise<OfficeResult>;
  stopTeam(id: string): Promise<OfficeResult>;
  fireWorker(id: string): Promise<OfficeResult>;
  returnWorker(id: string): Promise<OfficeResult>;
  /** The person chooses the folder in a window of Windows, so the page cannot name one. Null when they changed their mind. */
  addProject(): Promise<OfficeResult | null>;
  removeProject(id: string): Promise<OfficeResult>;
  giveTask(request: { workerId: string; projectIds: string[]; text: string }): Promise<OfficeResult>;
  continueTask(request: { id: string; text: string }): Promise<OfficeResult>;
  continueInterrupted(): Promise<OfficeResult>;
  stopTask(id: string): Promise<OfficeResult>;
  /** False when the question is no longer waiting. */
  answerQuestion(request: { taskId: string; questionId: string; decision: Decision; text: string }): Promise<boolean>;
  getChanges(taskId: string): Promise<FileChange[]>;
  /** With a path it is one file, even when somebody else has changed it later. */
  undoEdits(request: { taskId: string; path: string | null }): Promise<UndoResult>;
  setLimit(limit: number): Promise<void>;
  setSpendingLimits(limits: SpendingLimits): Promise<void>;
  setTheme(theme: Theme): Promise<void>;
  setNotifications(notifications: Notifications): Promise<void>;
  getUpdate(): Promise<UpdateState>;
  checkUpdate(): Promise<void>;
  /** Closes the office, installs the downloaded version and opens the program again. */
  installUpdate(): Promise<void>;
  /** What would be saved. The person reads it first. */
  makeReport(): Promise<string>;
  /** Saves exactly the last text of makeReport; the page cannot give another one. */
  saveReport(): Promise<ReportSaved>;
  openLicenses(): Promise<void>;
}

export type ReportSaved = 'saved' | 'cancelled' | 'failed';

/** What the page gets: the methods and a signal that the office has changed. */
export interface OfficeBridge extends OfficeApi {
  /** Returns a function that stops listening. */
  onOfficeChange(handler: () => void): () => void;
  /** The person has clicked a message of Windows about this task. */
  onOpenTask(handler: (taskId: string) => void): () => void;
  onUpdateChange(handler: () => void): () => void;
}

export const officeChanged = 'office:changed';
export const openTask = 'office:open-task';
export const updateChanged = 'app:update-changed';

export const channels = {
  getAppInfo: 'app:get-info',
  setLanguage: 'app:set-language',
  listConnections: 'connections:list',
  addConnection: 'connections:add',
  replaceKey: 'connections:replace-key',
  checkConnection: 'connections:check',
  removeConnection: 'connections:remove',
  openPage: 'app:open-page',
  getOffice: 'office:get',
  getTask: 'office:get-task',
  saveWorker: 'office:save-worker',
  askHr: 'office:ask-hr',
  planTeam: 'office:plan-team',
  cancelAsking: 'office:cancel-asking',
  startTeam: 'office:start-team',
  resumeTeam: 'office:resume-team',
  stopTeam: 'office:stop-team',
  fireWorker: 'office:fire-worker',
  returnWorker: 'office:return-worker',
  addProject: 'office:add-project',
  removeProject: 'office:remove-project',
  giveTask: 'office:give-task',
  continueTask: 'office:continue-task',
  continueInterrupted: 'office:continue-interrupted',
  stopTask: 'office:stop-task',
  answerQuestion: 'office:answer-question',
  getChanges: 'office:get-changes',
  undoEdits: 'office:undo-edits',
  setLimit: 'office:set-limit',
  setSpendingLimits: 'office:set-spending-limits',
  setTheme: 'app:set-theme',
  setNotifications: 'app:set-notifications',
  getUpdate: 'app:get-update',
  checkUpdate: 'app:check-update',
  installUpdate: 'app:install-update',
  makeReport: 'app:make-report',
  saveReport: 'app:save-report',
  openLicenses: 'app:open-licenses',
} as const satisfies Record<keyof OfficeApi, string>;
