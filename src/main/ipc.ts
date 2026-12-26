import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import { isUiAddress } from '../core/ui-files';
import { channels, type AppInfo, type ReportSaved } from '../shared/api';
import { isPageName, services, type ConnectionResult, type ConnectionView, type NewConnection, type PageName, type Service } from '../shared/connections';
import type { HrRequest, HrResult } from '../shared/hr';
import { decisions, isLimit, modes, roles, type Decision, type FileChange, type Mode, type OfficeResult, type OfficeView, type Role, type TaskDetails, type UndoResult, type WorkerDraft } from '../shared/office';
import { isTheme, newsKinds, readNotifications, type Notifications, type Theme } from '../shared/settings';
import { isDayMoney, isTaskTokens, type SpendingLimits } from '../shared/spending';
import { ranks, type Rank } from '../shared/structure';
import { mostParts, type PlanRequest, type PlanResult, type TeamDraft } from '../shared/team-work';
import { isLanguage, type Language } from '../shared/texts';
import type { UpdateState } from '../shared/updates';

export interface IpcHandlers {
  getAppInfo(): AppInfo;
  setLanguage(language: Language): void;
  listConnections(): ConnectionView[];
  addConnection(request: NewConnection): Promise<ConnectionResult>;
  replaceKey(id: string, key: string): Promise<ConnectionResult>;
  checkConnection(id: string): Promise<ConnectionResult>;
  removeConnection(id: string): ConnectionResult;
  openPage(page: PageName): Promise<void>;
  getOffice(): OfficeView;
  getTask(id: string): TaskDetails | null;
  saveWorker(draft: WorkerDraft): OfficeResult;
  askHr(request: HrRequest): Promise<HrResult>;
  planTeam(request: PlanRequest): Promise<PlanResult>;
  cancelAsking(): void;
  startTeam(draft: TeamDraft): OfficeResult;
  resumeTeam(id: string, skip: boolean): OfficeResult;
  stopTeam(id: string): OfficeResult;
  fireWorker(id: string): OfficeResult;
  returnWorker(id: string): OfficeResult;
  addProject(): Promise<OfficeResult | null>;
  removeProject(id: string): OfficeResult;
  giveTask(request: { workerId: string; projectIds: string[]; text: string }): OfficeResult;
  continueTask(id: string, text: string): OfficeResult;
  continueInterrupted(): OfficeResult;
  stopTask(id: string): OfficeResult;
  answerQuestion(taskId: string, questionId: string, decision: Decision, text: string): Promise<boolean>;
  getChanges(taskId: string): FileChange[];
  undoEdits(taskId: string, path: string | null): UndoResult;
  setLimit(limit: number): void;
  setSpendingLimits(limits: SpendingLimits): void;
  setTheme(theme: Theme): void;
  setNotifications(notifications: Notifications): void;
  getUpdate(): UpdateState;
  checkUpdate(): Promise<void>;
  installUpdate(): void;
  makeReport(): string;
  saveReport(): Promise<ReportSaved>;
  openLicenses(): Promise<void>;
}

/** Registers the allowed methods. Each one checks who is asking and what was sent. */
export function registerIpc(handlers: IpcHandlers): void {
  handle(channels.getAppInfo, () => handlers.getAppInfo());
  handle(channels.setLanguage, (language) => {
    if (!isLanguage(language)) throw new Error('Unknown language');
    handlers.setLanguage(language);
  });
  handle(channels.listConnections, () => handlers.listConnections());
  handle(channels.addConnection, (request) => {
    const { service, key, name, address, model } = fields(request);
    if (!services.includes(service as Service)) throw new Error('Unknown service');
    return handlers.addConnection({ service: service as Service, key: text(key), name: text(name), address: text(address), model: text(model) });
  });
  handle(channels.replaceKey, (request) => {
    const { id, key } = fields(request);
    return handlers.replaceKey(text(id), text(key));
  });
  handle(channels.checkConnection, (id) => handlers.checkConnection(text(id)));
  handle(channels.removeConnection, (id) => handlers.removeConnection(text(id)));
  handle(channels.openPage, (page) => {
    if (!isPageName(page)) throw new Error('Unknown page');
    return handlers.openPage(page);
  });
  handle(channels.getOffice, () => handlers.getOffice());
  handle(channels.getTask, (id) => handlers.getTask(text(id)));
  handle(channels.saveWorker, (request) => {
    const { id, name, role, position, instruction, connectionId, modelId, mode, others } = fields(request);
    if (!Array.isArray(others) || others.length > 1_000) throw new Error('Wrong request');
    if (!roles.includes(role as Role) || !modes.includes(mode as Mode)) throw new Error('Wrong request');
    return handlers.saveWorker({
      id: id === null ? null : text(id), name: text(name), role: role as Role, position: text(position), instruction: text(instruction, long),
      connectionId: text(connectionId), modelId: text(modelId), mode: mode as Mode, ...readPlace(request), others: others.map((other) => ({ workerId: text(fields(other)['workerId']), ...readPlace(other) })),
    });
  });
  handle(channels.askHr, (request) => {
    const { position, connectionId, modelId } = fields(request);
    return handlers.askHr({ position: text(position), connectionId: text(connectionId), modelId: text(modelId) });
  });
  handle(channels.planTeam, (request) => {
    const { projectId, leadId, workerIds, text: task } = fields(request);
    if (!Array.isArray(workerIds) || workerIds.length > 100) throw new Error('Wrong request');
    return handlers.planTeam({ projectId: text(projectId), leadId: text(leadId), workerIds: workerIds.map((id) => text(id)), text: text(task, long) });
  });
  handle(channels.cancelAsking, () => { handlers.cancelAsking(); });
  handle(channels.startTeam, (request) => {
    const { projectId, leadId, text: task, parts, limit } = fields(request);
    if (!Array.isArray(parts) || parts.length > mostParts || !(limit === null || isDayMoney(limit))) throw new Error('Wrong request');
    return handlers.startTeam({
      projectId: text(projectId), leadId: text(leadId), text: text(task, long), limit,
      parts: parts.map(fields).map((part) => ({ workerId: text(part['workerId']), title: text(part['title']), text: text(part['text']), together: part['together'] === true })),
    });
  });
  handle(channels.resumeTeam, (request) => {
    const { id, skip } = fields(request);
    return handlers.resumeTeam(text(id), skip === true);
  });
  handle(channels.stopTeam, (id) => handlers.stopTeam(text(id)));
  handle(channels.fireWorker, (id) => handlers.fireWorker(text(id)));
  handle(channels.returnWorker, (id) => handlers.returnWorker(text(id)));
  handle(channels.addProject, () => handlers.addProject());
  handle(channels.removeProject, (id) => handlers.removeProject(text(id)));
  handle(channels.giveTask, (request) => {
    const { workerId, projectIds, text: task } = fields(request);
    if (!Array.isArray(projectIds) || projectIds.length > 100) throw new Error('Wrong request');
    return handlers.giveTask({ workerId: text(workerId), projectIds: projectIds.map((id) => text(id)), text: text(task, long) });
  });
  handle(channels.continueTask, (request) => {
    const { id, text: message } = fields(request);
    return handlers.continueTask(text(id), text(message, long));
  });
  handle(channels.continueInterrupted, () => handlers.continueInterrupted());
  handle(channels.stopTask, (id) => handlers.stopTask(text(id)));
  handle(channels.answerQuestion, (request) => {
    const { taskId, questionId, decision, text: message } = fields(request);
    if (!decisions.includes(decision as Decision)) throw new Error('Wrong request');
    return handlers.answerQuestion(text(taskId), text(questionId), decision as Decision, text(message));
  });
  handle(channels.getChanges, (id) => handlers.getChanges(text(id)));
  handle(channels.undoEdits, (request) => {
    const { taskId, path } = fields(request);
    // Only a file that this task has changed is accepted, see Office.undo.
    return handlers.undoEdits(text(taskId), path === null ? null : text(path, 40_000));
  });
  handle(channels.setLimit, (limit) => {
    if (!isLimit(limit)) throw new Error('Wrong limit');
    handlers.setLimit(limit);
  });
  handle(channels.setSpendingLimits, (request) => {
    const { dayMoney, taskTokens } = fields(request);
    if (!(dayMoney === null || isDayMoney(dayMoney)) || !(taskTokens === null || isTaskTokens(taskTokens))) throw new Error('Wrong limit');
    handlers.setSpendingLimits({ dayMoney, taskTokens });
  });
  handle(channels.setTheme, (theme) => {
    if (!isTheme(theme)) throw new Error('Unknown theme');
    handlers.setTheme(theme);
  });
  handle(channels.setNotifications, (request) => {
    const wanted = fields(request);
    if (newsKinds.some((kind) => typeof wanted[kind] !== 'boolean')) throw new Error('Wrong request');
    handlers.setNotifications(readNotifications(wanted));
  });
  handle(channels.getUpdate, () => handlers.getUpdate());
  handle(channels.checkUpdate, () => handlers.checkUpdate());
  handle(channels.installUpdate, () => { handlers.installUpdate(); });
  handle(channels.makeReport, () => handlers.makeReport());
  handle(channels.saveReport, () => handlers.saveReport());
  handle(channels.openLicenses, () => handlers.openLicenses());
}

/** The same limit as in the fields of the window. */
const long = 20_000;

function fields(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null) throw new Error('Wrong request');
  return value as Record<string, unknown>;
}

function readPlace(value: unknown): { rank: Rank; managerId: string | null } {
  const { rank, managerId } = fields(value);
  if (!ranks.includes(rank as Rank)) throw new Error('Wrong request');
  return { rank: rank as Rank, managerId: managerId === null ? null : text(managerId) };
}

function text(value: unknown, longest = 5_000): string {
  // The value itself is not mentioned: it could be a key.
  if (typeof value !== 'string' || value.length > longest) throw new Error('Wrong request');
  return value;
}

function handle(channel: string, run: (argument: unknown) => unknown): void {
  ipcMain.handle(channel, (event: IpcMainInvokeEvent, argument: unknown) => {
    const frame = event.senderFrame;
    if (!frame || frame.parent || !isUiAddress(frame.url)) throw new Error('Request refused');
    return run(argument);
  });
}
