/** Splits a server-sent events stream into the data of each event, whatever the chunk borders are. */
export class SseReader {
  private readonly decoder = new TextDecoder();
  private rest = '';

  constructor(private readonly onData: (data: string) => void) {}

  push(chunk: Uint8Array): void {
    this.rest += this.decoder.decode(chunk, { stream: true });
    for (;;) {
      const end = /\r?\n\r?\n/.exec(this.rest);
      if (!end) return;
      const block = this.rest.slice(0, end.index);
      this.rest = this.rest.slice(end.index + end[0].length);
      const data = block.split(/\r?\n/).filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).replace(/^ /, '')).join('\n');
      if (data) this.onData(data);
    }
  }
}
