import type { Engine, EngineEvent } from '../engines/engine';
import type { EngineConnection } from '../engines/opencode-config';
import { ModelProxy, type ModelProxyOptions } from '../proxy/model-proxy';
import type { Connections } from './connections/connections';

export interface EngineSettings { connections: EngineConnection[]; proxyPassword: string }

interface Room {
  /** What the engine was started with, to see whether the connections have changed. */
  known: Map<string, string>;
  all: string;
  ready: Promise<Engine>;
  engine: Engine | null;
  proxy: ModelProxy | null;
  failed: boolean;
}

/** Starts the engine with the first task, and again when the connections have changed. */
export class EngineRoom {
  private room: Room | null = null;
  private closed = false;

  constructor(
    private readonly connections: Connections,
    private readonly create: (settings: EngineSettings) => Engine,
    private readonly onEvent: (event: EngineEvent) => void,
    private readonly admit: ModelProxyOptions['admit'],
  ) {}

  /** False when the engine has to be restarted for this model, which would interrupt other tasks. */
  fits(connectionId: string, modelId: string): boolean {
    if (!this.room || this.room.failed) return true;
    const { known, all } = describe(this.connections);
    const name = `${connectionId}\n${modelId}`;
    return this.room.all === all || (known.has(name) && this.room.known.get(name) === known.get(name));
  }

  /** The caller makes sure that nobody else works when the model does not fit. */
  get(connectionId: string, modelId: string): Promise<Engine> {
    if (this.closed) return Promise.reject(new Error('The office is closed'));
    if (this.room && !this.room.failed && this.fits(connectionId, modelId)) return this.room.ready;
    const old = this.room;
    const room: Room = { ...describe(this.connections), ready: Promise.reject(new Error('Not started')), engine: null, proxy: null, failed: false };
    room.ready.catch(() => undefined);
    this.room = room;
    room.ready = this.open(room, old);
    room.ready.catch(() => { room.failed = true; });
    return room.ready;
  }

  async close(): Promise<void> {
    this.closed = true;
    const room = this.room;
    if (!room) return;
    // The engine may be still starting: its stop() ends that too.
    await room.engine?.stop();
    await room.ready.catch(() => undefined);
    await end(room);
  }

  private async open(room: Room, old: Room | null): Promise<Engine> {
    if (old) await end(old);
    const proxy = new ModelProxy({ connections: this.connections.forProxy(), readKey: (id) => this.connections.readKey(id), admit: this.admit });
    room.proxy = proxy;
    try {
      await proxy.start();
      if (this.closed) throw new Error('The office is closed');
      const engine = this.create({ connections: this.connections.forEngine((id) => proxy.urlFor(id)), proxyPassword: proxy.password });
      room.engine = engine;
      let again: { resolve: (engine: Engine) => void; reject: (error: Error) => void } | null = null;
      engine.onEvent((event) => {
        if (this.room !== room) return;
        if (event.type === 'engine') {
          if (event.state === 'restarting' && !again) {
            room.ready = new Promise((resolve, reject) => { again = { resolve, reject }; });
            room.ready.catch(() => undefined);
          }
          if (event.state === 'ready') { again?.resolve(engine); again = null; }
          if (event.state === 'failed' || event.state === 'stopped') {
            room.failed = true;
            again?.reject(new Error(event.reason ?? 'The engine has stopped'));
            again = null;
          }
        }
        this.onEvent(event);
      });
      await engine.start();
      return engine;
    } catch (error) {
      await proxy.stop();
      throw error;
    }
  }
}

async function end(room: Room): Promise<void> {
  await room.engine?.stop();
  await room.proxy?.stop();
}

function describe(connections: Connections): Pick<Room, 'known' | 'all'> {
  const addresses = new Map(connections.forProxy().map((item) => [item.id, item]));
  const known = new Map<string, string>();
  for (const { models, ...connection } of connections.forEngine(() => '')) {
    for (const model of models) known.set(`${connection.id}\n${model.id}`, JSON.stringify([connection, addresses.get(connection.id), model]));
  }
  return { known, all: JSON.stringify([...known]) };
}
