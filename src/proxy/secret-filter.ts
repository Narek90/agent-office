import { Transform, type TransformCallback } from 'node:stream';

/**
 * Replaces a secret in a stream, even when it is split between chunks. Holds back only an ending
 * that could be the beginning of the secret, so live text is not delayed.
 */
export class SecretFilter extends Transform {
  private rest = Buffer.alloc(0);
  private readonly secret: Buffer;

  constructor(secret: string, private readonly replacement = Buffer.from('***')) {
    super();
    this.secret = Buffer.from(secret);
  }

  override _transform(chunk: Buffer, _encoding: BufferEncoding, done: TransformCallback): void {
    if (this.secret.length === 0) {
      done(null, chunk);
      return;
    }
    let data = Buffer.concat([this.rest, chunk]);
    for (let at = data.indexOf(this.secret); at !== -1; at = data.indexOf(this.secret)) {
      this.push(data.subarray(0, at));
      this.push(this.replacement);
      data = data.subarray(at + this.secret.length);
    }
    let held = Math.min(this.secret.length - 1, data.length);
    while (held > 0 && !data.subarray(data.length - held).equals(this.secret.subarray(0, held))) held--;
    this.rest = Buffer.from(data.subarray(data.length - held));
    done(null, data.subarray(0, data.length - held));
  }

  override _flush(done: TransformCallback): void {
    done(null, this.rest);
  }
}
