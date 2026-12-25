import { mkdirSync, renameSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Entry, Mode, Project, Task, Worker } from '../shared/office';
import type { FileCopy } from './file-copies';

/** A task with the parts that the window does not need. */
export interface SavedTask extends Task {
  /** The engine keeps the conversation under this name. */
  sessionId: string | null;
  /** The person's words that the worker has not received yet. */
  unsent: string | null;
  /** The rights it started with: changing the worker does not change a running task. */
  mode: Mode | null;
  queuedAt: string;
}

const version = 1;
const schema = `
  CREATE TABLE workers (id TEXT PRIMARY KEY, data TEXT NOT NULL);
  CREATE TABLE projects (id TEXT PRIMARY KEY, data TEXT NOT NULL);
  CREATE TABLE tasks (id TEXT PRIMARY KEY, data TEXT NOT NULL);
  CREATE TABLE entries (position INTEGER PRIMARY KEY, task_id TEXT NOT NULL, key TEXT NOT NULL, data TEXT NOT NULL, UNIQUE (task_id, key));
  CREATE TABLE copies (position INTEGER PRIMARY KEY, task_id TEXT NOT NULL, path TEXT NOT NULL, copy TEXT, at TEXT NOT NULL);
  CREATE INDEX copies_of_task ON copies (task_id);
`;

/** Everything the office remembers. No keys are stored here. */
export class Store {
  private readonly database: DatabaseSync;

  constructor(file: string) {
    this.database = open(file);
  }

  workers(): Worker[] { return this.all('workers') as Worker[]; }
  projects(): Project[] { return this.all('projects') as Project[]; }
  tasks(): SavedTask[] { return this.all('tasks') as SavedTask[]; }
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

  saveCopy(taskId: string, { path, copy, at }: FileCopy): void {
    this.database.prepare('INSERT INTO copies (task_id, path, copy, at) VALUES (?, ?, ?, ?)').run(taskId, path, copy, at);
  }

  copies(taskId: string): FileCopy[] {
    return this.database.prepare('SELECT path, copy, at FROM copies WHERE task_id = ? ORDER BY position').all(taskId) as unknown as FileCopy[];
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

  private all(table: 'workers' | 'projects' | 'tasks'): unknown[] {
    return this.database.prepare(`SELECT data FROM ${table} ORDER BY rowid`).all().map(read);
  }

  private save(table: 'workers' | 'projects' | 'tasks', item: { id: string }): void {
    this.database.prepare(`INSERT INTO ${table} (id, data) VALUES (?, ?) ON CONFLICT (id) DO UPDATE SET data = excluded.data`).run(item.id, JSON.stringify(item));
  }
}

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

function prepare(file: string): DatabaseSync {
  const database = new DatabaseSync(file);
  try {
    const found = Number(database.prepare('PRAGMA user_version').get()?.['user_version']);
    if (found > version) throw new Error('The data was saved by a newer version of the program');
    if (database.prepare('PRAGMA quick_check').get()?.['quick_check'] !== 'ok') throw Object.assign(new Error('The data is damaged'), { errcode: 11 });
    if (found === 0) database.exec(`BEGIN; ${schema} PRAGMA user_version = ${String(version)}; COMMIT;`);
    return database;
  } catch (error) {
    database.close();
    throw error;
  }
}
