import type { UpdateState } from '../shared/updates';

/** Where new versions come from. */
export interface UpdateSource {
  /** The number of a newer version, or null. */
  find(): Promise<string | null>;
  download(): Promise<void>;
}

/** Looks for a new version and downloads it. Installing always waits for the person. */
export class Updates {
  private now: UpdateState;

  constructor(private readonly source: UpdateSource | null, private readonly onChange: () => void) {
    this.now = { kind: source ? 'idle' : 'off' };
  }

  get state(): UpdateState {
    return this.now;
  }

  async check(): Promise<void> {
    const { source } = this;
    if (!source || ['checking', 'downloading', 'ready'].includes(this.now.kind)) return;
    this.set({ kind: 'checking' });
    try {
      const version = await source.find();
      if (version === null) {
        this.set({ kind: 'latest' });
        return;
      }
      this.set({ kind: 'downloading', version });
      await source.download();
      this.set({ kind: 'ready', version });
    } catch (error) {
      // Without internet this is usual, and the next check comes by itself.
      console.error('A new version could not be checked or downloaded:', error instanceof Error ? error.message.slice(0, 300) : error);
      this.set({ kind: 'failed' });
    }
  }

  private set(state: UpdateState): void {
    this.now = state;
    this.onChange();
  }
}
