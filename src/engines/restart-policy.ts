/** Decides whether a crashed engine may be started again and how long to wait first. */
export class RestartPolicy {
  private failures = 0;
  private startedAt = 0;

  constructor(
    private readonly delays: readonly number[] = [1_000, 3_000, 10_000],
    private readonly stableAfter = 60_000,
    private readonly now: () => number = Date.now,
  ) {}

  started(): void {
    this.startedAt = this.now();
  }

  /** Milliseconds to wait, or null when the attempts are used up. */
  crashed(): number | null {
    if (this.startedAt !== 0 && this.now() - this.startedAt >= this.stableAfter) this.failures = 0;
    this.startedAt = 0;
    return this.delays[this.failures++] ?? null;
  }

  reset(): void {
    this.failures = 0;
    this.startedAt = 0;
  }
}
