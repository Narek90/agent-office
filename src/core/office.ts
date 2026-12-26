import { randomUUID } from 'node:crypto';
import { basename, join } from 'node:path';
import type { Engine, EngineEvent } from '../engines/engine';
import {
  isActive, isEnded, isInterrupted, modes, roles,
  type Decision, type Entry, type FileChange, type OfficeProblem, type OfficeResult, type OfficeView, type Project, type Reason,
  type TaskDetails, type TaskState, type TaskView, type UndoResult, type Wait, type Worker, type WorkerDraft,
} from '../shared/office';
import type { ModelInfo, Price } from '../shared/connections';
import { hiring, longestPosition, type HrProblem, type HrRequest, type HrResult } from '../shared/hr';
import { longestPart, longestTitle, mostParts, planning, type PlanRequest, type PlanResult, type StepKind, type TeamDraft, type TeamStep, type TeamWork } from '../shared/team-work';
import type { NewsKind } from '../shared/settings';
import { isSound, newcomer, placesOf, ranks, type StaffPlace } from '../shared/structure';
import { limitState, sum, tokensOf, type SpendingLimits } from '../shared/spending';
import type { Admission } from '../proxy/model-proxy';
import type { MeasuredUsage } from '../proxy/usage-meter';
import type { Connections } from './connections/connections';
import { EngineRoom, type EngineSettings } from './engine-room';
import { copyBeforeEdit, exists, printOf } from './file-copies';
import { AnswerError, type ModelQuestion } from './ask-model';
import { askHr, type StaffMember } from './hr';
import { checkNewProject, checkProject, FolderError, overlap, type PrivatePlaces } from './folders';
import { isFree } from './spending/cost';
import { Spending } from './spending/spending';
import type { SavedTask, Store } from './store';
import { decide, grantOf } from './tasks/decide';
import { planQueue, type Place } from './tasks/queue';
import { readQuestion, shortPath, targetOf, type ReadQuestion } from './tasks/questions';
import { isLost, modelReason, startReason, TaskError } from './tasks/reasons';
import { mayHaveSecrets } from './tasks/secrets';
import { assertMove } from './tasks/states';
import { makePlan, membersOf, namesIn, nextMove, readFixes } from './team-work';
import { chainsOf, keepBeside, putBack, stateOf } from './undo';

/** What the program itself says to a worker, in the language of the person. */
export interface WorkerWords {
  instruction(worker: Worker): string;
  /** After an interruption. */
  goOn: string;
  /** The conversation was lost, so it is told again. */
  retell(earlier: string[]): string;
  refused: string;
  refusedLook: string;
  refusedPrivate: string;
  refusedNoCopy: string;
  /** Files that the person has put back, so the worker must not count on its edits. */
  undone(files: string[]): string;
  /** Goes into the name of a file that is kept beside. */
  besideMark: string;
  /** The language of the HR agent's answers, in English. */
  hrLanguage: string;
  /** What a worker is by profession. */
  job(worker: Worker): string;
  /** The words for one step of the work of a team. */
  teamStep(step: { kind: StepKind; goal: string; plan: string; title: string; text: string; reports: { name: string; title: string; text: string }[]; members: string }): string;
  stepTitle(kind: StepKind): string;
}

export interface OfficeOptions {
  store: Store;
  connections: Connections;
  createEngine: (settings: EngineSettings) => Engine;
  copiesFolder: string;
  places: PrivatePlaces;
  limit: number;
  spendingLimits: SpendingLimits;
  words: () => WorkerWords;
  onChange: () => void;
  /** Something that the person may want to know while they are away. */
  onNews: (kind: NewsKind, task: { id: string; title: string; worker: string }) => void;
  /** The spending of the day has come to 80% of the limit, or to the limit itself. */
  onMoney: (state: 'near' | 'reached', spent: number, limit: number) => void;
}

/** A task that the engine works on now. It holds its folder until the engine has really let it go. */
interface Run extends Place {
  task: SavedTask;
  project: Project;
  engine: Engine | null;
  /** The price at the start: money is counted with it even if the connection is removed meanwhile. */
  model: { connectionId: string; modelId: string; price: Price | null };
  /** The message has reached the engine, so stopping needs its help. */
  sent: boolean;
  /** Late news about an earlier message must not end this one. */
  sawWork: boolean;
  stopping: boolean;
  failure: { reason: Reason; detail: string } | null;
  questions: Map<string, ReadQuestion>;
  answered: Set<string>;
  /** How the worker explains its commands. */
  reasons: Map<string, string>;
  action: TaskView['action'];
  /** Commands that have not ended yet. */
  commands: Set<string>;
  retry: number | null;
  unsaved: Map<string, Entry>;
  /** When each step began. */
  began: Map<string, string>;
  idle: boolean;
  onIdle: (() => void) | null;
}

class Refuse extends Error {
  constructor(readonly problem: OfficeProblem) {
    super(problem);
  }
}

const now = (): string => new Date().toISOString();
const abortTimeout = 10_000;
/** What a worker of a team is told about the others: the last reports, and not all of each one. */
const longestMemory = 6;
const longestReport = 3_000;
/** The engine confirms a stop when it has asked Windows to end the command, which takes a moment longer. */
const commandEnds = 1_500;

/** Workers, projects and tasks, and the only place that decides what the engine does next. */
export class Office {
  private workers: Worker[];
  private projects: Project[];
  private tasks: SavedTask[];
  private limit: number;
  private spendingLimits: SpendingLimits;
  private readonly spending: Spending;
  private readonly runs = new Map<string, Run>();
  private readonly sessions = new Map<string, Run>();
  private waits = new Map<string, Wait | null>();
  private readonly room: EngineRoom;
  private changeTimer: NodeJS.Timeout | null = null;
  private saveTimer: NodeJS.Timeout | null = null;
  private closing: Promise<void> | null = null;
  private teams: TeamWork[];
  /** A request of the HR agent or for a plan. */
  private asking: { stop: AbortController; ended: Promise<unknown> } | null = null;

  constructor(private readonly options: OfficeOptions) {
    const { store, connections, createEngine } = options;
    this.limit = options.limit;
    this.spendingLimits = options.spendingLimits;
    this.spending = new Spending(store);
    this.workers = store.workers();
    this.projects = store.projects();
    this.tasks = store.tasks();
    this.teams = store.teams();
    this.room = new EngineRoom(connections, createEngine, (event) => { this.receive(event); }, (request) => this.admit(request));
    // Nothing starts by itself after an interruption: work costs money, so the person decides.
    for (const task of this.tasks) if (!isEnded(task)) this.move(task, 'stopped', 'app-closed');
    for (const team of this.teams) if (team.state === 'working') this.changeTeam(team, { state: 'paused' });
  }

  view(): OfficeView {
    return {
      workers: this.workers, projects: this.projects, limit: this.limit, spendingLimits: this.spendingLimits, hiring: this.spending.of(hiring), planning: this.spending.of(planning),
      teams: [...this.teams].reverse(),
      tasks: this.tasks.map((task) => this.taskView(task)).reverse(),
    };
  }

  details(taskId: string): TaskDetails | null {
    const task = this.tasks.find(({ id }) => id === taskId);
    if (!task) return null;
    const fresh = new Map(this.runs.get(taskId)?.unsaved);
    const saved = this.options.store.entries(taskId).map((entry) => {
      const newer = fresh.get(entry.key);
      fresh.delete(entry.key);
      return newer ?? entry;
    });
    return { task: this.taskView(task), entries: [...saved, ...fresh.values()] };
  }

  saveWorker(draft: WorkerDraft): OfficeResult {
    return this.attempt(() => {
      const name = draft.name.trim().slice(0, 40);
      if (name === '') throw new Refuse('worker-name');
      if (!roles.includes(draft.role) || !modes.includes(draft.mode)) throw new Refuse('unexpected');
      if (!this.modelOf(draft)) throw new Refuse('worker-model');
      const known = draft.id === null ? null : this.workerOf(draft.id);
      const { role, connectionId, modelId, mode } = draft;
      const id = known?.id ?? randomUUID();
      const { places, own } = this.placesAfter(draft, id);
      const worker: Worker = {
        id, name, role, ...(role === 'custom' ? { position: (draft.position ?? '').trim().slice(0, longestPosition) } : {}), instruction: draft.instruction.trim(), connectionId, modelId, mode, fired: known?.fired ?? false,
        rank: own.rank, managerId: own.managerId,
      };
      this.putWorkers([...this.moved(places.filter(({ workerId }) => workerId !== id)), worker]);
      return id;
    });
  }

  /** The company as it will be when this worker is saved. A person can be overseen only by somebody who works here, and nobody by themselves. */
  private placesAfter(draft: WorkerDraft, id: string): { places: StaffPlace[]; own: StaffPlace } {
    const known = this.workers.find((worker) => worker.id === id);
    const own: StaffPlace = { workerId: id, rank: draft.rank ?? known?.rank ?? 'specialist', managerId: (draft.managerId === undefined ? known?.managerId : draft.managerId) ?? null };
    const changed = new Map((draft.others ?? []).map((place) => [place.workerId, { ...place, managerId: place.managerId === newcomer ? id : place.managerId }]));
    const present = placesOf(this.workers).filter(({ workerId }) => workerId !== id);
    // Somebody could have been fired since the proposal was made.
    const isHere = (managerId: string | null): boolean => managerId === null || managerId === id || present.some(({ workerId }) => workerId === managerId);
    const places = [...present.map((place) => {
      const next = changed.get(place.workerId);
      return next && isHere(next.managerId) ? next : place;
    }), own];
    if (!places.every(({ rank }) => ranks.includes(rank))) throw new Refuse('unexpected');
    if (!isSound(places)) throw new Refuse('worker-manager');
    return { places, own };
  }

  /** Only those whose place is really different. */
  private moved(places: readonly StaffPlace[]): Worker[] {
    return places.flatMap(({ workerId, rank, managerId }) => {
      const worker = this.workerOf(workerId);
      return (worker.rank ?? 'specialist') === rank && (worker.managerId ?? null) === managerId ? [] : [{ ...worker, rank, managerId }];
    });
  }

  /** Works only when the person asks, and hires nobody: the person reads the proposal first. */
  async askHr({ position: typed, connectionId, modelId }: HrRequest): Promise<HrResult> {
    const refuse = (problem: HrProblem): HrResult => ({ ok: false, problem });
    const position = typed.trim().slice(0, longestPosition);
    if (position === '') return refuse('position');
    const model = this.modelOf({ connectionId, modelId });
    if (!model) return refuse('worker-model');
    const asked = await this.ask(hiring, connectionId, model, (question) => askHr(question, position, this.options.words().hrLanguage, this.staff()));
    return asked.ok ? { ok: true, proposal: asked.answer } : asked;
  }

  /** Everybody who works now, as the HR agent sees them. */
  private staff(): StaffMember[] {
    return placesOf(this.workers).map((place) => {
      const worker = this.workerOf(place.workerId);
      return { ...place, name: worker.name, job: this.options.words().job(worker), instruction: worker.instruction };
    });
  }

  /** The lead only offers a plan. The person reads it, changes it and starts it. */
  async planTeam({ projectId, leadId, workerIds, text: typed }: PlanRequest): Promise<PlanResult> {
    try {
      const text = typed.trim();
      if (text === '') throw new Refuse('task-text');
      const project = this.projectOf(projectId);
      if (project.removed) throw new Refuse('project-removed');
      const lead = this.workerOf(leadId);
      const workers = [...new Set(workerIds)].map((id) => this.workerOf(id));
      if (workers.length === 0) throw new Refuse('team-workers');
      if ([lead, ...workers].some(({ fired }) => fired)) throw new Refuse('worker-fired');
      const model = this.modelOf(lead);
      if (!model) return { ok: false, problem: 'no-model' };
      checkProject(project.path);
      const asked = await this.ask(planning, lead.connectionId, model, (question) => (
        makePlan(question, workers.map((worker) => ({ ...worker, job: this.options.words().job(worker), overseer: workers.find(({ id }) => id === worker.managerId)?.name ?? '' })), namesIn(project.path), text)));
      return asked.ok ? { ok: true, parts: asked.answer } : asked;
    } catch (error) {
      if (error instanceof Refuse || error instanceof FolderError) return { ok: false, problem: error.problem };
      throw error;
    }
  }

  /** One question to a model at a time. Its money counts towards the day. */
  private async ask<Answer>(purpose: string, connectionId: string, model: ModelInfo, run: (question: ModelQuestion) => Promise<Answer>):
  Promise<{ ok: true; answer: Answer } | { ok: false; problem: HrProblem } | { ok: false; problem: null }> {
    if (this.isDayOver(model.price)) return { ok: false, problem: 'day-limit' };
    if (this.closing) return { ok: false, problem: null };
    this.cancelAsking();
    const stop = new AbortController();
    const asked = run({
      connections: this.options.connections, connectionId, model, signal: stop.signal,
      admit: () => ({ count: (usage) => { this.count(purpose, { connectionId, modelId: model.id, price: model.price }, usage); } }),
    });
    const current = { stop, ended: asked.catch(() => undefined) };
    this.asking = current;
    try {
      return { ok: true, answer: await asked };
    } catch (error) {
      if (stop.signal.aborted) return { ok: false, problem: null };
      if (error instanceof AnswerError) return { ok: false, problem: error.problem };
      console.error('A question to a model has failed:', error);
      return { ok: false, problem: 'unexpected' };
    } finally {
      if (this.asking === current) this.asking = null;
    }
  }

  /** The service stops writing, so the rest of the answer costs nothing. */
  cancelAsking(): void {
    this.asking?.stop.abort();
  }

  startTeam({ projectId, leadId, text: typed, parts, limit }: TeamDraft): OfficeResult {
    return this.attempt(() => {
      const text = typed.trim();
      if (text === '') throw new Refuse('task-text');
      if (this.projectOf(projectId).removed) throw new Refuse('project-removed');
      if (parts.length === 0 || parts.length > mostParts || parts.some((part) => part.text.trim() === '')) throw new Refuse('team-part');
      const workers = [leadId, ...parts.map(({ workerId }) => workerId)].map((id) => this.workerOf(id));
      if (workers.some(({ fired }) => fired)) throw new Refuse('worker-fired');
      if (workers.some((worker) => !this.modelOf(worker))) throw new Refuse('worker-model');
      if (workers.some((worker) => this.isDayOver(this.priceOf(worker)))) throw new Refuse('day-limit');
      const team: TeamWork = {
        id: randomUUID(), title: titleOf(text), text, projectId, leadId, state: 'working', problem: null, limit, usedBefore: 0, createdAt: now(), endedAt: null,
        steps: parts.map((part) => ({
          kind: 'part', workerId: part.workerId, title: part.title.trim().slice(0, longestTitle) || titleOf(part.text.trim()), text: part.text.trim().slice(0, longestPart),
          together: part.together, taskId: null, skipped: false,
        })),
      };
      this.options.store.saveTeam(team);
      this.teams.push(team);
      this.schedule();
      return team.id;
    });
  }

  /** After a pause or a stop. The person agrees to more work, so the limit of the team begins again. */
  resumeTeam(id: string, skip: boolean): OfficeResult {
    return this.attempt(() => {
      const team = this.teamOf(id);
      if (team.state !== 'paused' && team.state !== 'stopped') throw new Refuse('unexpected');
      if (this.projectOf(team.projectId).removed) throw new Refuse('project-removed');
      const failed = (step: TeamStep): boolean => !step.skipped && step.taskId !== null && this.tasks.some((task) => task.id === step.taskId && (task.state === 'error' || task.state === 'stopped'));
      const steps = team.steps.map((step, index) => {
        // Without a failed task it is the next step that could not begin.
        const isNext = !team.steps.some(failed) && index === team.steps.findIndex((other) => other.taskId === null && !other.skipped);
        return skip && (failed(step) || isNext) ? { ...step, skipped: true } : step;
      });
      const next: Partial<TeamWork> = { steps, usedBefore: this.costOf(team), problem: null };
      this.options.store.saveTeam({ ...team, ...next });
      Object.assign(team, next);
      for (const { taskId } of team.steps.filter(failed)) {
        const result = this.continueTask(taskId ?? '', '');
        if (!result.ok) throw new Refuse(result.problem);
      }
      this.changeTeam(team, { state: 'working', endedAt: null });
      this.schedule();
      return id;
    });
  }

  stopTeam(id: string): OfficeResult {
    return this.attempt(() => {
      const team = this.teamOf(id);
      if (team.state === 'done') throw new Refuse('unexpected');
      this.changeTeam(team, { state: 'stopped', problem: null, endedAt: now() });
      this.stopAll((task) => task.teamId === id, 'by-you');
      return id;
    });
  }

  /** Stops the worker's tasks. Files and history stay. */
  fireWorker(id: string): OfficeResult {
    return this.attempt(() => {
      const worker = this.workerOf(id);
      // Nobody is left without an overseer: the next one above takes them.
      const under = this.workers.filter(({ managerId }) => managerId === id).map((other) => ({ ...other, managerId: worker.managerId ?? null }));
      this.putWorkers([...under, { ...worker, fired: true }]);
      this.stopAll((task) => task.workerId === id, 'fired');
      return id;
    });
  }

  returnWorker(id: string): OfficeResult {
    return this.attempt(() => {
      this.putWorkers([{ ...this.workerOf(id), fired: false }]);
      return id;
    });
  }

  addProject(folder: string): OfficeResult {
    return this.attempt(() => {
      const path = checkNewProject(folder, this.options.places);
      const known = this.projects.find((project) => project.path.toLowerCase() === path.toLowerCase());
      if (known && !known.removed) throw new Refuse('folder-already');
      const project = known ? { ...known, removed: false } : { id: randomUUID(), name: basename(path), path, removed: false };
      this.putProject(project);
      return project.id;
    });
  }

  /** Only the program forgets the folder; nothing in it is touched. */
  removeProject(id: string): OfficeResult {
    return this.attempt(() => {
      this.putProject({ ...this.projectOf(id), removed: true });
      this.stopAll((task) => task.projectId === id, 'project-removed');
      return id;
    });
  }

  /** One task for each folder, each with its own conversation. */
  giveTask(request: { workerId: string; projectIds: string[]; text: string }): OfficeResult {
    return this.attempt(() => {
      const text = request.text.trim();
      if (text === '') throw new Refuse('task-text');
      const worker = this.workerOf(request.workerId);
      if (worker.fired) throw new Refuse('worker-fired');
      const projects = [...new Set(request.projectIds)].map((id) => this.projectOf(id));
      if (projects.length === 0) throw new Refuse('task-folder');
      if (projects.some(({ removed }) => removed)) throw new Refuse('project-removed');
      if (this.isDayOver(this.priceOf(worker))) throw new Refuse('day-limit');
      const at = now();
      const tasks = projects.map((project): SavedTask => ({
        id: randomUUID(), workerId: worker.id, projectId: project.id, title: titleOf(text), state: 'queued', reason: null, detail: '',
        createdAt: at, queuedAt: at, startedAt: null, endedAt: null, sessionId: null, unsent: text, mode: null, grants: [], notice: null,
      }));
      this.options.store.together(() => {
        for (const task of tasks) {
          this.options.store.saveTask(task);
          this.options.store.saveEntry(task.id, { key: randomUUID(), at, kind: 'you', text });
        }
      });
      this.tasks.push(...tasks);
      this.schedule();
      return tasks[0]?.id ?? '';
    });
  }

  /** Goes on with the same conversation. Without a text the worker simply finishes what was interrupted. */
  continueTask(id: string, typed: string): OfficeResult {
    return this.attempt(() => {
      const task = this.tasks.find((item) => item.id === id);
      if (!task || !isEnded(task)) throw new Refuse('unexpected');
      const text = typed.trim();
      if (text === '' && task.state === 'done') throw new Refuse('task-text');
      const worker = this.workerOf(task.workerId);
      if (worker.fired) throw new Refuse('worker-fired');
      if (this.projectOf(task.projectId).removed) throw new Refuse('project-removed');
      if (this.isDayOver(this.priceOf(worker))) throw new Refuse('day-limit');
      const at = now();
      const next: SavedTask = {
        ...task, state: 'queued', reason: null, detail: '', queuedAt: at, endedAt: null, mode: null,
        // The person agrees to more work, so the limit of one task begins again.
        usedBefore: this.tokensOf(task),
        unsent: [task.unsent, text].filter(Boolean).join('\n\n') || null,
      };
      assertMove(task.state, next.state);
      this.options.store.together(() => {
        this.options.store.saveTask(next);
        if (text !== '') this.options.store.saveEntry(id, { key: randomUUID(), at, kind: 'you', text });
      });
      const failed = task.state !== 'done';
      Object.assign(task, next);
      const team = this.teams.find((item) => item.id === task.teamId);
      if (team?.state === 'paused' && failed) this.changeTeam(team, { state: 'working', problem: null, usedBefore: this.costOf(team) });
      this.schedule();
      return id;
    });
  }

  /** Everything that a crash or closing the program has interrupted, in the old order. */
  continueInterrupted(): OfficeResult {
    for (const task of this.tasks.filter(isInterrupted).sort((a, b) => a.queuedAt.localeCompare(b.queuedAt))) {
      const result = this.continueTask(task.id, '');
      if (!result.ok && (result.problem === 'not-saved' || result.problem === 'day-limit')) return result;
    }
    return { ok: true, id: '' };
  }

  stopTask(id: string): OfficeResult {
    return this.attempt(() => {
      this.stopAll((task) => task.id === id, 'by-you');
      return id;
    });
  }

  /** False when the question is not waiting any more. */
  async answer(taskId: string, questionId: string, decision: Decision, typed: string): Promise<boolean> {
    const run = this.runs.get(taskId);
    const question = run?.questions.get(questionId);
    if (!run?.engine || !question || run.stopping || run.answered.has(questionId)) return false;
    const grant = grantOf(question);
    // The window does not offer it then, but the rule must hold here too.
    if (decision === 'similar' && grant === null) return false;
    if (decision === 'no') {
      run.answered.add(questionId);
      this.note(run, question, 'no');
      await this.reply(run, question, false, typed.trim() || this.options.words().refused);
      return true;
    }
    if (decision === 'similar' && grant !== null) {
      run.task.grants = [...new Set([...run.task.grants ?? [], grant])];
      this.save(run.task);
    }
    await this.allow(run, question, decision === 'similar' ? 'similar' : 'yes');
    // Other questions may be similar too.
    if (decision === 'similar') for (const other of [...run.questions.values()]) if (this.verdict(run, other) === 'allow') await this.allow(run, other, null);
    return true;
  }

  /** What the edits of a task have changed, and what of it can be undone now. */
  changes(taskId: string): FileChange[] {
    const project = this.projects.find(({ id }) => id === this.tasks.find((task) => task.id === taskId)?.projectId);
    if (!project) return [];
    return [...chainsOf(this.options.store.copies(taskId)).values()].map((chain) => (
      { path: chain[0].path, name: shortPath(chain[0].path, project.path), ...stateOf(chain) }
    ));
  }

  /**
   * Puts files back as they were before the task. A file that somebody else has changed later is left alone,
   * unless the person names it; then its present version is kept beside.
   */
  undo(taskId: string, forced: string | null): UndoResult {
    const { store, words } = this.options;
    try {
      const task = this.tasks.find(({ id }) => id === taskId);
      if (!task) throw new Refuse('unexpected');
      const project = this.projectOf(task.projectId);
      if (!isEnded(task) || this.runs.has(taskId)) throw new Refuse('undo-running');
      if ([...this.runs.values()].some((run) => run.writes && overlap(run.path, project.path))) throw new Refuse('undo-busy');
      // Without the folder every new file would look as if it were already removed.
      if (!exists(project.path)) throw new Refuse('folder-missing');
      const chains = chainsOf(store.copies(taskId));
      const chosen = forced === null ? [...chains.values()] : [chains.get(forced.toLowerCase())].filter((chain) => chain !== undefined);
      if (forced !== null && chosen.length === 0) throw new Refuse('unexpected');
      const done: string[] = [];
      let left = 0;
      let failed = false;
      for (const chain of chosen) {
        const { path } = chain[0];
        const { state } = stateOf(chain);
        if (state === 'no-copy' || (state === 'conflict' && forced === null)) {
          left++;
          continue;
        }
        try {
          if (state === 'conflict') keepBeside(path, words().besideMark);
          if (state !== 'same') putBack(chain);
          store.markUndone(taskId, path);
          if (state !== 'same') done.push(shortPath(path, project.path));
        } catch (error) {
          console.error('A file could not be put back:', error);
          failed = true;
        }
      }
      if (done.length > 0) {
        task.notice = [task.notice, words().undone(done)].filter(Boolean).join('\n');
        store.together(() => {
          store.saveTask(task);
          store.saveEntry(taskId, { key: randomUUID(), at: now(), kind: 'undone', files: done });
        });
      }
      this.changed();
      return failed ? { ok: false, problem: 'undo-failed' } : { ok: true, left };
    } catch (error) {
      this.changed();
      if (error instanceof Refuse) return { ok: false, problem: error.problem };
      console.error('Edits could not be undone:', error);
      return { ok: false, problem: 'undo-failed' };
    }
  }

  setLimit(limit: number): void {
    this.limit = limit;
    this.schedule();
  }

  setSpendingLimits(limits: SpendingLimits): void {
    this.spendingLimits = limits;
    this.schedule();
  }

  /** Call when connections have changed: a waiting task may be able to start now. */
  refresh(): void {
    this.schedule();
  }

  /** Ends the engine and saves everything. Unfinished tasks can be continued after the next start. */
  close(): Promise<void> {
    this.closing ??= this.shut();
    return this.closing;
  }

  private async shut(): Promise<void> {
    for (const task of this.tasks) if (!isEnded(task)) this.move(task, 'stopped', 'app-closed');
    for (const run of this.runs.values()) {
      run.stopping = true;
      run.questions.clear();
    }
    this.saveEntries();
    if (this.changeTimer) clearTimeout(this.changeTimer);
    this.cancelAsking();
    try {
      await this.asking?.ended;
      await this.room.close();
    } finally {
      this.saveEntries();
      this.runs.clear();
      this.options.store.close();
    }
  }

  private schedule(): void {
    this.changed();
    if (this.closing) return;
    for (const team of this.teams) if (team.state === 'working') this.advance(team);
    // They do not wait for the next day: nothing may begin to spend money while nobody is there.
    for (const task of this.tasks) {
      if (task.state === 'queued' && !this.runs.has(task.id) && this.isDayOver(this.priceOf(this.workerOf(task.workerId)))) this.move(task, 'stopped', 'day-limit');
    }
    const queued = this.tasks.filter(({ id, state }) => state === 'queued' && !this.runs.has(id)).sort((a, b) => a.queuedAt.localeCompare(b.queuedAt));
    const places = queued.map((task): Place => ({
      id: task.id, path: this.projectOf(task.projectId).path, writes: this.modeOf(task) !== 'look',
    }));
    this.waits = planQueue([...this.runs.values()], places, this.limit);
    for (const task of queued) {
      if (this.waits.get(task.id) !== null) continue;
      const worker = this.workerOf(task.workerId);
      // The engine learns about new connections only when it starts, and that would interrupt the others.
      if (this.modelOf(worker) && !this.room.fits(worker.connectionId, worker.modelId) && this.runs.size > 0) this.waits.set(task.id, { kind: 'engine' });
      else this.begin(task, worker);
    }
  }

  private modeOf(task: SavedTask): Worker['mode'] {
    return task.look ? 'look' : this.workerOf(task.workerId).mode;
  }

  /** Gives the next steps of a team to its workers, or finds out that it has to stop. */
  private advance(team: TeamWork): void {
    const project = this.projectOf(team.projectId);
    if (project.removed) {
      this.changeTeam(team, { state: 'stopped', problem: 'project-removed', endedAt: now() });
      return;
    }
    const looks = (step: TeamStep): boolean => step.kind === 'check' || step.kind === 'final' || this.workerOf(step.workerId).mode === 'look';
    const move = nextMove(team.steps, (id) => (this.runs.has(id) ? 'busy' : this.tasks.find((task) => task.id === id)?.state ?? 'error'), looks);
    if (move.kind === 'wait') return;
    if (move.kind === 'pause') {
      this.changeTeam(team, { state: 'paused' });
      return;
    }
    if (move.kind === 'ended') {
      const more = this.moreSteps(team, move.last);
      if (more.length === 0) {
        this.changeTeam(team, { state: 'done', endedAt: now() });
        this.tellAbout(team, 'done');
        return;
      }
      this.changeTeam(team, { steps: [...team.steps, ...more] });
      this.advance(team);
      return;
    }
    const workers = move.steps.map((step) => this.workerOf(step.workerId));
    const problem: OfficeProblem | null = workers.some(({ fired }) => fired) ? 'worker-fired' : workers.some((worker) => !this.modelOf(worker)) ? 'worker-model'
      : workers.some((worker) => this.isDayOver(this.priceOf(worker))) ? 'day-limit' : this.isTeamOver(team) ? 'team-limit' : null;
    if (problem) {
      this.changeTeam(team, { state: 'paused', problem });
      // About the limit of the day the person is told anyway.
      if (problem !== 'day-limit') this.tellAbout(team, problem === 'team-limit' ? 'limit' : 'error');
      return;
    }
    const at = now();
    const begun = new Map(move.steps.map((step): [TeamStep, SavedTask] => [step, {
      id: randomUUID(), workerId: step.workerId, projectId: team.projectId, title: step.title, state: 'queued', reason: null, detail: '',
      createdAt: at, queuedAt: at, startedAt: null, endedAt: null, sessionId: null, unsent: this.wordsFor(team, step), mode: null, grants: [], notice: null,
      teamId: team.id, look: step.kind === 'check' || step.kind === 'final',
    }]));
    const steps = team.steps.map((step) => ({ ...step, taskId: begun.get(step)?.id ?? step.taskId }));
    try {
      this.options.store.together(() => {
        for (const task of begun.values()) {
          this.options.store.saveTask(task);
          this.options.store.saveEntry(task.id, { key: randomUUID(), at, kind: 'you', text: task.unsent ?? '' });
        }
        this.options.store.saveTeam({ ...team, steps });
      });
    } catch (error) {
      console.error('The next part of a team was not saved:', error);
      this.changeTeam(team, { state: 'paused', problem: 'not-saved' });
      return;
    }
    team.steps = steps;
    this.tasks.push(...begun.values());
  }

  /** The news opens the last task. Without one the person has only just pressed the button and sees it anyway. */
  private tellAbout(team: TeamWork, kind: NewsKind): void {
    const id = team.steps.findLast(({ taskId, skipped }) => taskId !== null && !skipped)?.taskId;
    if (id) this.options.onNews(kind, { id, title: team.title, worker: this.workerOf(team.leadId).name });
  }

  /** The parts are ready: the lead checks them, then what it has found is repaired once, then it looks again. */
  private moreSteps(team: TeamWork, last: TeamStep | null): TeamStep[] {
    if (!last) return [];
    const words = this.options.words();
    const step = (kind: StepKind, workerId: string, text = ''): TeamStep => ({ kind, workerId, title: words.stepTitle(kind), text, together: false, taskId: null, skipped: false });
    if (last.kind === 'part') return team.steps.some(({ kind }) => kind === 'check') ? [] : [step('check', team.leadId)];
    if (last.kind === 'fix') return team.steps.some(({ kind }) => kind === 'final') ? [] : [step('final', team.leadId)];
    if (last.kind === 'final' || team.steps.some(({ kind }) => kind === 'fix')) return [];
    return readFixes(this.reportOf(last), membersOf(team)).map(({ workerId, text }) => step('fix', workerId, text));
  }

  /** The last words of a worker in its task. */
  private reportOf({ taskId }: TeamStep): string {
    const entry = taskId === null ? undefined : this.options.store.entries(taskId).findLast(({ kind }) => kind === 'worker');
    return entry?.kind === 'worker' ? entry.text : '';
  }

  private wordsFor(team: TeamWork, step: TeamStep): string {
    const words = this.options.words();
    const nameOf = (id: string): string => this.workerOf(id).name;
    const members = membersOf(team);
    return words.teamStep({
      kind: step.kind, goal: team.text, title: step.title, text: step.text,
      plan: team.steps.filter(({ kind }) => kind === 'part').map(({ workerId, title }, index) => `${String(index + 1)}. ${nameOf(workerId)}: ${title}`).join('\n'),
      members: members.map((id, index) => `${String(index + 1)} = ${nameOf(id)}`).join(', '),
      reports: team.steps.filter(({ taskId, skipped }) => taskId !== null && !skipped).slice(-longestMemory)
        .map((done) => ({ name: nameOf(done.workerId), title: done.title, text: this.reportOf(done).slice(0, longestReport) })).filter(({ text }) => text !== ''),
    });
  }

  private changeTeam(team: TeamWork, changes: Partial<TeamWork>): void {
    Object.assign(team, changes);
    try {
      this.options.store.saveTeam(team);
    } catch (error) {
      console.error('The work of a team was not saved:', error);
    }
    this.changed();
  }

  private teamOf(id: string): TeamWork {
    const found = this.teams.find((team) => team.id === id);
    if (!found) throw new Refuse('unexpected');
    return found;
  }

  private costOf({ id }: TeamWork): number {
    return sum(this.tasks.filter(({ teamId }) => teamId === id).flatMap((task) => this.spending.of(task.id))).cost;
  }

  private isTeamOver(team: TeamWork): boolean {
    return team.limit !== null && this.costOf(team) - team.usedBefore >= team.limit;
  }

  private begin(task: SavedTask, hired: Worker): void {
    const worker: Worker = { ...hired, mode: this.modeOf(task) };
    const project = this.projectOf(task.projectId);
    const run: Run = {
      id: task.id, path: project.path, writes: worker.mode !== 'look', task, project, engine: null,
      model: { connectionId: worker.connectionId, modelId: worker.modelId, price: this.priceOf(worker) }, sent: false, sawWork: false, stopping: false,
      failure: null, questions: new Map(), answered: new Set(), reasons: new Map(), action: null, commands: new Set(), retry: null, unsaved: new Map(), began: new Map(), idle: false, onIdle: null,
    };
    this.runs.set(task.id, run);
    task.mode = worker.mode;
    task.startedAt = now();
    this.move(task, 'starting');
    this.prepare(run, worker).catch((error: unknown) => {
      const reason = startReason(error);
      if (reason === 'engine-failed') console.error('A task could not start:', error);
      this.finish(run, 'error', reason);
    });
  }

  private async prepare(run: Run, worker: Worker): Promise<void> {
    const { task, project } = run;
    const { connectionId, modelId } = worker;
    checkProject(project.path);
    if (!this.modelOf(worker)) throw new TaskError('no-model');
    const engine = await this.room.get(connectionId, modelId);
    // Others could be waiting for this engine.
    this.schedule();
    if (this.left(run)) return;
    run.engine = engine;
    const words = this.options.words();
    /** False when the task was stopped first, so the worker has not received the words. */
    const send = async (sessionId: string, text: string): Promise<boolean> => {
      if (run.stopping || !this.isCurrent(run)) return false;
      this.sessions.set(sessionId, run);
      await engine.send(sessionId, { text, instruction: words.instruction(worker), connectionId, modelId });
      return true;
    };
    const startNew = async (text: string): Promise<boolean> => {
      task.sessionId = await engine.createSession(project.path, task.title);
      this.save(task);
      return send(task.sessionId, text);
    };
    const waiting = task.unsent;
    const notice = task.notice ?? null;
    const text = [notice, waiting ?? words.goOn].filter(Boolean).join('\n\n');
    let received: boolean;
    if (task.sessionId === null) received = await startNew(text);
    else {
      try {
        received = await send(task.sessionId, text);
      } catch (error) {
        if (!isLost(error)) throw error;
        this.sessions.delete(task.sessionId);
        received = await startNew([words.retell(this.options.store.entries(task.id).flatMap((entry) => (entry.kind === 'you' || entry.kind === 'worker' ? [entry.text] : []))), notice].filter(Boolean).join('\n\n'));
      }
    }
    if (!received) {
      this.left(run);
      return;
    }
    // Kept until now: after a crash before this line the words are sent again, not lost.
    // Something could have been added at the end in the meantime.
    if (waiting !== null) task.unsent = task.unsent?.slice(waiting.length).trim() || null;
    if (notice !== null) task.notice = null;
    this.save(task);
    if (!this.isCurrent(run)) return;
    run.sent = true;
    if (run.stopping) await this.letGo(run);
  }

  /** Stopped while it was still getting ready: nothing has been sent, so it can go at once. */
  private left(run: Run): boolean {
    if (!run.stopping) return !this.isCurrent(run);
    this.release(run);
    return true;
  }

  private receive(event: EngineEvent): void {
    if (event.type === 'engine') {
      if (event.state === 'restarting' || event.state === 'failed') this.engineLost();
      return;
    }
    const run = event.sessionId === undefined ? undefined : this.sessions.get(event.sessionId);
    if (!run) {
      if (event.type === 'error') console.error('The engine reported an error:', event.message);
      return;
    }
    if (event.type === 'status' && event.status === 'idle') {
      this.becameIdle(run);
      return;
    }
    // Also after a stop: the edit has happened, and undoing needs to know how the file looked then.
    if (event.type === 'tool' && (event.status === 'completed' || event.status === 'error')) this.rememberEdit(run, event.callId);
    if (run.stopping) return;
    switch (event.type) {
      case 'status':
        run.sawWork = true;
        this.updateState(run);
        break;
      case 'retry':
        run.retry = event.attempt;
        break;
      case 'text':
        run.sawWork = true;
        run.retry = null;
        run.action = null;
        if (event.text.trim() !== '') this.write(run, { key: event.partId, at: now(), kind: 'worker', text: event.text });
        break;
      case 'tool': {
        run.sawWork = true;
        run.retry = null;
        const { callId, tool, status, input } = event;
        const target = targetOf(input, run.project.path);
        if (typeof input['description'] === 'string') run.reasons.set(callId, input['description'].slice(0, 300));
        run.action = { tool, target };
        if (tool === 'bash' && (status === 'pending' || status === 'running')) run.commands.add(callId);
        else run.commands.delete(callId);
        this.write(run, { key: callId, at: now(), kind: 'action', tool, target, status });
        break;
      }
      case 'permission':
        run.sawWork = true;
        this.asked(run, event);
        break;
      case 'permission-answered':
        run.questions.delete(event.id);
        this.updateState(run);
        break;
      case 'error':
        run.failure = event.kind === 'aborted' ? null : { reason: modelReason(event), detail: event.message.slice(0, 500) };
        break;
      case 'usage':
        // Money is counted in admit(): the engine says nothing about answers that were cut off.
        break;
    }
    this.changed();
  }

  /** Every request to a model comes through here first. */
  private admit({ sessionId, connectionId }: { sessionId: string | null; connectionId: string }): Admission {
    const run = sessionId === null ? undefined : this.sessions.get(sessionId);
    if (!run || run.stopping || !this.isCurrent(run) || run.model.connectionId !== connectionId) return { refuse: 'This request belongs to no working task' };
    const { taskTokens } = this.spendingLimits;
    const reason = this.isDayOver(run.model.price) ? 'day-limit' : taskTokens !== null && this.portionOf(run.task) >= taskTokens ? 'task-limit'
      : this.teams.some((team) => team.id === run.task.teamId && this.isTeamOver(team)) && !isFree(run.model.price) ? 'team-limit' : null;
    if (reason) {
      this.stopAll((task) => task === run.task, reason);
      return { refuse: 'The limit set by the user is reached' };
    }
    return { count: (usage) => { this.count(run.task.id, run.model, usage); } };
  }

  /** Also after a stop: the service takes money for the part that it has already written. */
  private count(id: string, model: Run['model'], usage: MeasuredUsage): void {
    const { dayMoney } = this.spendingLimits;
    const before = limitState(this.spending.today().cost, dayMoney);
    this.spending.add(id, model, usage);
    const { cost } = this.spending.today();
    const after = limitState(cost, dayMoney);
    this.changed();
    if (dayMoney === null || after === before || after === 'fine') return;
    this.options.onMoney(after, cost, dayMoney);
    // Those who work are stopped by their next request, so that a finished answer is not lost.
    if (after === 'reached') this.schedule();
  }

  /** Models that cost nothing may go on. An unknown price is not free. */
  private isDayOver(price: Price | null): boolean {
    return !isFree(price) && limitState(this.spending.today().cost, this.spendingLimits.dayMoney) === 'reached';
  }

  private tokensOf(task: SavedTask): number {
    return tokensOf(sum(this.spending.of(task.id)));
  }

  private portionOf(task: SavedTask): number {
    return this.tokensOf(task) - (task.usedBefore ?? 0);
  }

  private priceOf(worker: Worker): Price | null {
    return this.modelOf(worker)?.price ?? null;
  }

  private modelOf({ connectionId, modelId }: { connectionId: string; modelId: string }): ModelInfo | null {
    return this.options.connections.list().find(({ id }) => id === connectionId)?.models.find(({ id }) => id === modelId) ?? null;
  }

  private asked(run: Run, event: Extract<EngineEvent, { type: 'permission' }>): void {
    if (run.questions.has(event.id) || run.answered.has(event.id)) return;
    const question = readQuestion(event, run.project.path);
    const verdict = this.verdict(run, question);
    switch (verdict) {
      case 'look':
      case 'private': {
        run.answered.add(event.id);
        const words = this.options.words();
        this.note(run, question, 'not-allowed');
        void this.reply(run, question, false, verdict === 'look' ? words.refusedLook : words.refusedPrivate);
        return;
      }
      case 'allow':
        void this.allow(run, question, null);
        return;
      case 'search':
        // Nobody can answer it until the folder has been looked through.
        run.answered.add(event.id);
        void mayHaveSecrets(question.place).then((secrets) => {
          if (run.stopping || !this.isCurrent(run)) return;
          run.answered.delete(event.id);
          if (secrets) this.show(run, question);
          else void this.allow(run, question, null);
        });
        return;
      case 'ask':
        this.show(run, question);
    }
  }

  private show(run: Run, question: ReadQuestion): void {
    run.questions.set(question.id, question);
    this.updateState(run);
    this.changed();
  }

  private verdict(run: Run, question: ReadQuestion): ReturnType<typeof decide> {
    const { mode, grants } = run.task;
    return decide(question, { mode: mode ?? 'look', grants: grants ?? [], project: run.project.path, own: this.options.places.own });
  }

  /** The only way to a "yes" for the engine. Without a note the person was not asked. */
  private async allow(run: Run, question: ReadQuestion, note: 'yes' | 'similar' | null): Promise<void> {
    run.answered.add(question.id);
    // The copy comes before the consent. Without it there would be no way back, so the edit is refused.
    const isSafe = question.kind !== 'edit' || this.copyFiles(run, question);
    if (!isSafe || note !== null) this.note(run, question, isSafe && note !== null ? note : 'no-copy');
    await this.reply(run, question, isSafe, this.options.words().refusedNoCopy);
  }

  private rememberEdit(run: Run, callId: string): void {
    try {
      for (const { path, after, callId: ofCopy } of this.options.store.copies(run.id)) {
        if (ofCopy === callId && after === null) this.options.store.endCopy(run.id, callId, path, printOf(path));
      }
    } catch (error) {
      // Then the file counts as changed by somebody else, and the person decides.
      console.error('The result of an edit was not remembered:', error);
    }
  }

  private async reply(run: Run, question: ReadQuestion, yes: boolean, explanation: string): Promise<void> {
    try {
      await run.engine?.answerPermission(question.id, yes ? 'once' : 'reject', explanation);
    } catch (error) {
      // The task was stopped or the engine has crashed in the meantime; other events tell about that.
      console.error('An answer did not reach the engine:', error instanceof Error ? error.message : error);
    }
    run.questions.delete(question.id);
    this.updateState(run);
    this.changed();
  }

  private copyFiles(run: Run, question: ReadQuestion): boolean {
    try {
      if (question.files.length === 0) throw new Error('The engine did not say which file it will change');
      const copies = copyBeforeEdit(question.files, join(this.options.copiesFolder, run.id), question.callId);
      this.options.store.together(() => { for (const copy of copies) this.options.store.saveCopy(run.id, copy); });
      return true;
    } catch (error) {
      console.error('A file could not be copied before an edit:', error);
      return false;
    }
  }

  private note(run: Run, { id, kind, target }: ReadQuestion, answer: Extract<Entry, { kind: 'answer' }>['answer']): void {
    this.write(run, { key: id, at: now(), kind: 'answer', question: kind, target: shortPath(target, run.project.path).slice(0, 1_000), answer });
  }

  private updateState(run: Run): void {
    if (run.stopping || !this.isCurrent(run)) return;
    const state: TaskState = run.questions.size > 0 ? 'waiting' : 'working';
    if (run.task.state !== state && isActive(run.task)) this.move(run.task, state);
  }

  private becameIdle(run: Run): void {
    if (run.stopping) {
      run.idle = true;
      run.onIdle?.();
      return;
    }
    if (!run.sawWork) return;
    if (run.failure) this.finish(run, 'error', run.failure.reason, run.failure.detail);
    else this.finish(run, 'done', null);
  }

  /** The engine is gone and nothing runs any more. Tasks still waiting for it are not touched. */
  private engineLost(): void {
    for (const run of [...this.runs.values()]) {
      if (!run.engine) continue;
      if (run.stopping) this.release(run);
      else this.finish(run, 'stopped', 'engine-crashed');
    }
  }

  private stopAll(matches: (task: SavedTask) => boolean, reason: Reason): void {
    for (const task of this.tasks) {
      if (isEnded(task) || !matches(task)) continue;
      const run = this.runs.get(task.id);
      this.move(task, 'stopped', reason);
      if (!run) continue;
      run.stopping = true;
      run.questions.clear();
      if (run.sent) void this.letGo(run);
    }
    this.saveEntries();
    this.schedule();
  }

  /** Until the engine confirms, a command could still be changing files, so the folder stays taken. */
  private async letGo(run: Run): Promise<void> {
    const { sessionId } = run.task;
    let timer: NodeJS.Timeout | undefined;
    const idle = new Promise<void>((resolve) => {
      run.onIdle = resolve;
      if (run.idle) resolve();
      timer = setTimeout(resolve, abortTimeout);
    });
    try {
      if (sessionId !== null) await run.engine?.abort(sessionId);
      await idle;
    } catch (error) {
      console.error('A task could not be stopped in the engine:', error instanceof Error ? error.message : error);
      await idle;
    } finally {
      clearTimeout(timer);
      if (run.commands.size > 0) await new Promise((resolve) => { setTimeout(resolve, commandEnds); });
      this.release(run);
    }
  }

  private finish(run: Run, state: 'done' | 'stopped' | 'error', reason: Reason | null, detail = ''): void {
    if (!this.isCurrent(run)) return;
    // Stopped by the person a moment earlier: that stays the reason.
    if (!run.stopping) this.move(run.task, state, reason, detail);
    this.release(run);
  }

  private release(run: Run): void {
    if (!this.isCurrent(run)) return;
    this.saveEntries();
    this.runs.delete(run.id);
    run.onIdle?.();
    if (run.task.sessionId !== null) this.sessions.delete(run.task.sessionId);
    this.schedule();
  }

  /** A stopped task may already have a new run while the old one is still closing. */
  private isCurrent(run: Run): boolean {
    return this.runs.get(run.id) === run;
  }

  private move(task: SavedTask, state: TaskState, reason: Reason | null = null, detail = ''): void {
    assertMove(task.state, state);
    Object.assign(task, { state, reason, detail, ...(isEnded({ state }) ? { endedAt: now() } : {}) });
    this.save(task);
    this.changed();
    const kind = reason === 'engine-crashed' ? 'error' : reason === 'task-limit' || reason === 'team-limit' ? 'limit' : state;
    // About a team the person hears once, when all of it is ready.
    if (kind === 'done' && task.teamId !== undefined) return;
    if (kind === 'waiting' || kind === 'done' || kind === 'error' || kind === 'limit') {
      this.options.onNews(kind, { id: task.id, title: task.title, worker: this.workerOf(task.workerId).name });
    }
  }

  /** Work goes on when the disk is full; new tasks are refused then, see attempt(). */
  private save(task: SavedTask): void {
    try {
      this.options.store.saveTask(task);
    } catch (error) {
      console.error('A task was not saved:', error);
    }
  }

  private write(run: Run, entry: Entry): void {
    const at = run.began.get(entry.key) ?? entry.at;
    run.began.set(entry.key, at);
    run.unsaved.set(entry.key, { ...entry, at });
    // An answer arrives in many small pieces, and saving each one would wear the disk.
    this.saveTimer ??= setTimeout(() => { this.saveEntries(); }, 1_000);
  }

  private saveEntries(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    const runs = [...this.runs.values()].filter(({ unsaved }) => unsaved.size > 0);
    if (runs.length === 0) return;
    try {
      this.options.store.together(() => {
        for (const run of runs) for (const entry of run.unsaved.values()) this.options.store.saveEntry(run.id, entry);
      });
      for (const run of runs) run.unsaved.clear();
    } catch (error) {
      console.error('The conversation was not saved:', error);
    }
  }

  private taskView(task: SavedTask): TaskView {
    const { id, workerId, projectId, title, state, reason, detail, createdAt, startedAt, endedAt } = task;
    const run = this.runs.get(id);
    return {
      id, workerId, projectId, title, state, reason, detail, createdAt, startedAt, endedAt,
      wait: state === 'queued' ? this.waits.get(id) ?? null : null,
      questions: run ? [...run.questions.values()].filter((question) => !run.answered.has(question.id)).map(({ id: questionId, kind, target, diff, diffCut, dangers, similar, callId }) => ({
        id: questionId, kind, target, diff, diffCut, dangers, similar, why: kind === 'command' ? run.reasons.get(callId) ?? '' : '',
      })) : [],
      action: run && !run.stopping ? run.action : null,
      retry: run && !run.stopping ? run.retry : null,
      spent: this.spending.of(id), portion: this.portionOf(task), ...(task.teamId === undefined ? {} : { teamId: task.teamId }),
    };
  }

  private workerOf(id: string): Worker {
    const found = this.workers.find((worker) => worker.id === id);
    if (!found) throw new Refuse('unexpected');
    return found;
  }

  private projectOf(id: string): Project {
    const found = this.projects.find((project) => project.id === id);
    if (!found) throw new Refuse('unexpected');
    return found;
  }

  /** All of them or nobody: half of a company would make no sense. */
  private putWorkers(workers: readonly Worker[]): void {
    this.options.store.together(() => { for (const worker of workers) this.options.store.saveWorker(worker); });
    this.workers = workers.reduce(put<Worker>, this.workers);
  }

  private putProject(project: Project): void {
    this.options.store.saveProject(project);
    this.projects = put(this.projects, project);
  }

  private attempt(run: () => string): OfficeResult {
    try {
      const id = run();
      this.changed();
      return { ok: true, id };
    } catch (error) {
      if (error instanceof Refuse || error instanceof FolderError) return { ok: false, problem: error.problem };
      console.error('The office could not save a change:', error);
      return { ok: false, problem: 'not-saved' };
    }
  }

  private changed(): void {
    if (this.closing) return;
    this.changeTimer ??= setTimeout(() => {
      this.changeTimer = null;
      this.options.onChange();
    }, 80);
  }
}

const put = <Item extends { id: string }>(items: Item[], item: Item): Item[] =>
  (items.some(({ id }) => id === item.id) ? items.map((old) => (old.id === item.id ? item : old)) : [...items, item]);

/** The first line of the task, cut between words. */
export function titleOf(text: string): string {
  const line = text.split('\n')[0]?.trim() ?? '';
  if (line.length <= 60) return line;
  const cut = line.slice(0, 60);
  const space = cut.lastIndexOf(' ');
  return `${cut.slice(0, space > 30 ? space : 60).replace(/[\s,.;:]+$/, '')}…`;
}
