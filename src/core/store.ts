import { mkdirSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { printOf } from './file-copies';
import type { Entry, Mode, Project, Task, Worker } from '../shared/office';
import type { FileCopy } from './file-copies';
import { clean, type DaySpent } from '../shared/spending';
import type { TeamWork } from '../shared/team-work';

/** A task with the parts that the window does not need. */
export interface SavedTask extends Task {
  /** The engine keeps the conversation under this name. */
  sessionId: string | null;
  /** The person's words that the worker has not received yet. */
  unsent: string | null;
  /** The rights it started with: changing the worker does not change a running task. */
  mode: Mode | null;
  queuedAt: string;
  /** What the person allowed with "and similar ones". Tasks of older versions have none. */
  grants?: string[];
  /** What the program has to tell the worker with the next message. */
  notice?: string | null;
  /** Tokens it had used when the person last let it work: the limit counts from there. */
  usedBefore?: number;
  /** It may only look, whatever the worker may do otherwise: the lead checks and does not repair. */
  look?: boolean;
}

/** One request to a model. */
export interface UsageRecord extends DaySpent { taskId: string; at: string; connectionId: string; modelId: string }

const version = 4;
const schema = `
  CREATE TABLE workers (id TEXT PRIMARY KEY, data TEXT NOT NULL);
  CREATE TABLE projects (id TEXT PRIMARY KEY, data TEXT NOT NULL);
  CREATE TABLE tasks (id TEXT PRIMARY KEY, data TEXT NOT NULL);
  CREATE TABLE entries (position INTEGER PRIMARY KEY, task_id TEXT NOT NULL, key TEXT NOT NULL, data TEXT NOT NULL, UNIQUE (task_id, key));
  CREATE TABLE copies (position INTEGER PRIMARY KEY, task_id TEXT NOT NULL, path TEXT NOT NULL, copy TEXT, at TEXT NOT NULL);
  CREATE INDEX copies_of_task ON copies (task_id);
`;
/** Version 2: enough about each edit to undo it safely. */
const toSecond = `
  ALTER TABLE copies ADD COLUMN before TEXT;
  ALTER TABLE copies ADD COLUMN after TEXT;
  ALTER TABLE copies ADD COLUMN call_id TEXT NOT NULL DEFAULT '';
  ALTER TABLE copies ADD COLUMN undone INTEGER NOT NULL DEFAULT 0;
`;

/** Version 3: what each request has cost. An empty cost means that the price was unknown. */
const toThird = `
  CREATE TABLE usage (
    position INTEGER PRIMARY KEY, task_id TEXT NOT NULL, at TEXT NOT NULL, day TEXT NOT NULL, connection_id TEXT NOT NULL, model_id TEXT NOT NULL,
    input INTEGER NOT NULL, output INTEGER NOT NULL, cache_read INTEGER NOT NULL, cache_write INTEGER NOT NULL, cost REAL, estimated INTEGER NOT NULL
  );
`;

/** Version 4: works of a whole team. */
const toFourth = 'CREATE TABLE teams (id TEXT PRIMARY KEY, data TEXT NOT NULL);';

/** Everything the office remembers. No keys are stored here. */
export class Store {
  private readonly database: DatabaseSync;

  constructor(file: string) {
    this.database = open(file);
  }

  workers(): Worker[] { return this.all('workers') as Worker[]; }
  projects(): Project[] { return this.all('projects') as Project[]; }
  tasks(): SavedTask[] { return this.all('tasks') as SavedTask[]; }
  teams(): TeamWork[] { return this.all('teams') as TeamWork[]; }
  saveTeam(team: TeamWork): void { this.save('teams', team); }
  saveWorker(worker: Worker): void { this.save('workers', worker); }
  saveProject(project: Project): void { this.save('projects', project); }
  saveTask(task: SavedTask): void { this.save('tasks', task); }

  entries(taskId: string): Entry[] {
    return this.database.prepare('SELECT data FROM entries WHERE task_id = ? ORDER BY position').all(taskId).map(read) as Entry[];
  }

  /** An entry with a known key is replaced in its place. */
  saveEntry(taskId: string, entry: Entry): void {
    this.database.prepare('INSERT INTO entries (task_id, key, data) VALUES (?, ?, ?) ON CONFLICT (task_id, key) DO UPDATE SET data = excluded.data')
      .run(taskId, entry.key, JSON.stringify(entry));
  }

  saveCopy(taskId: string, { path, copy, at, before, after, callId }: FileCopy): void {
    this.database.prepare('INSERT INTO copies (task_id, path, copy, at, before, after, call_id) VALUES (?, ?, ?, ?, ?, ?, ?)').run(taskId, path, copy, at, before, after, callId);
  }

  /** Remembers how the file looked right after the edit. */
  endCopy(taskId: string, callId: string, path: string, after: string): void {
    this.database.prepare('UPDATE copies SET after = ? WHERE task_id = ? AND call_id = ? AND path = ? AND after IS NULL').run(after, taskId, callId, path);
  }

  /** Edits that are not undone yet, in their order. */
  copies(taskId: string): FileCopy[] {
    return this.database.prepare('SELECT path, copy, at, before, after, call_id AS callId FROM copies WHERE task_id = ? AND undone = 0 ORDER BY position').all(taskId) as unknown as FileCopy[];
  }

  /** The copies themselves are kept. */
  markUndone(taskId: string, path: string): void {
    this.database.prepare('UPDATE copies SET undone = 1 WHERE task_id = ? AND path = ? COLLATE NOCASE').run(taskId, path);
  }

  addUsage({ taskId, at, day, connectionId, modelId, input, output, cacheRead, cacheWrite, cost, unpriced, estimated }: UsageRecord): void {
    this.database.prepare('INSERT INTO usage (task_id, at, day, connection_id, model_id, input, output, cache_read, cache_write, cost, estimated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(taskId, at, day, connectionId, modelId, input, output, cacheRead, cacheWrite, unpriced ? null : cost, Number(estimated));
  }

  /** One sum for each task and day. */
  usage(): (DaySpent & { taskId: string })[] {
    return this.database.prepare(`
      SELECT task_id AS taskId, day, SUM(input) AS input, SUM(output) AS output, SUM(cache_read) AS cacheRead, SUM(cache_write) AS cacheWrite,
        COALESCE(SUM(cost), 0) AS cost, MAX(cost IS NULL) AS unpriced, MAX(estimated) AS estimated
      FROM usage GROUP BY task_id, day ORDER BY day`).all().map((row) => {
      const sums = row as unknown as DaySpent & { taskId: string };
      return { ...sums, cost: clean(sums.cost), unpriced: row['unpriced'] === 1, estimated: row['estimated'] === 1 };
    });
  }

  /** All of it is saved, or nothing. */
  together(run: () => void): void {
    this.database.exec('BEGIN IMMEDIATE');
    try {
      run();
      this.database.exec('COMMIT');
    } catch (error) {
      if (this.database.isTransaction) this.database.exec('ROLLBACK');
      throw error;
    }
  }

  close(): void {
    if (this.database.isOpen) this.database.close();
  }

  private all(table: Table): unknown[] {
    return this.database.prepare(`SELECT data FROM ${table} ORDER BY rowid`).all().map(read);
  }

  private save(table: Table, item: { id: string }): void {
    this.database.prepare(`INSERT INTO ${table} (id, data) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET data = excluded.data`).run(item.id, JSON.stringify(item));
  }
}

type Table = 'workers' | 'projects' | 'tasks' | 'teams';
const read = (row: Record<string, unknown>): unknown => JSON.parse(String(row['data']));

function open(file: string): DatabaseSync {
  mkdirSync(dirname(file), { recursive: true });
  try {
    return prepare(file);
  } catch (error) {
    // Only a damaged file is put aside. A newer version or a locked file must stay as it is.
    const code = (error as { errcode?: number }).errcode;
    if (code !== 11 && code !== 26) throw error;
    renameSync(file, `${file}.damaged-${String(Date.now())}`);
    return prepare(file);
  }
}

/** The first version did not remember fingerprints. What came after those edits stays unknown. */
function describeOldCopies(database: DatabaseSync): void {
  const save = database.prepare('UPDATE copies SET before = ? WHERE position = ?');
  for (const { position, copy } of database.prepare('SELECT position, copy FROM copies WHERE before IS NULL').all() as { position: number; copy: string | null }[]) {
    let before = 'none';
    if (copy !== null) {
      try {
        before = printOf(copy);
      } catch {
        before = 'unknown';
      }
    }
    save.run(copy !== null && before === 'none' ? 'unknown' : before, position);
  }
}

function prepare(file: string): DatabaseSync {
  const database = new DatabaseSync(file);
  try {
    const found = Number(database.prepare('PRAGMA user_version').get()?.['user_version']);
    if (found > version) throw new Error('The data was saved by a newer version of the program');
    if (database.prepare('PRAGMA quick_check').get()?.['quick_check'] !== 'ok') throw Object.assign(new Error('The data is damaged'), { errcode: 11 });
    if (found < version) {
      database.exec(`BEGIN; ${found < 1 ? schema : ''} ${found < 2 ? toSecond : ''} ${found < 3 ? toThird : ''} ${toFourth}`);
      if (found < 2) describeOldCopies(database);
      database.exec(`PRAGMA user_version = ${String(version)}; COMMIT;`);
    }
    return database;
  } catch (error) {
    database.close();
    throw error;
  }
}
