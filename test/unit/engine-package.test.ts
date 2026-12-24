import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { engine, extractFile, matchesIntegrity, search } from '../../scripts/engine-package.mjs';

function entry(path: string, content: string, size = Buffer.byteLength(content)): Buffer {
  const header = Buffer.alloc(512);
  header.write(path, 0);
  header.write(`${size.toString(8).padStart(11, '0')}\0`, 124);
  header.write('0', 156);
  return Buffer.concat([header, Buffer.from(content), Buffer.alloc((512 - (Buffer.byteLength(content) % 512)) % 512)]);
}
const pack = (...entries: Buffer[]): Buffer => gzipSync(Buffer.concat([...entries, Buffer.alloc(1024)]));

describe('engine package', () => {
  it.each([engine, search])('names one fixed version everywhere: $url', (source) => {
    expect(source.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(source.url).toContain(`-${source.version}.tgz`);
    expect(source.url.startsWith('https://registry.npmjs.org/')).toBe(true);
  });

  it('accepts only an unchanged download', () => {
    const data = Buffer.from('engine');
    const integrity = `sha512-${createHash('sha512').update(data).digest('base64')}`;
    expect(matchesIntegrity(data, integrity)).toBe(true);
    expect(matchesIntegrity(Buffer.from('Engine'), integrity)).toBe(false);
    for (const wrong of ['', 'sha512-', 'sha1-abc', integrity.replace('sha512', 'md5')]) expect(matchesIntegrity(data, wrong)).toBe(false);
  });

  it('takes exactly the requested file out of the archive', () => {
    const archive = pack(entry('package/package.json', '{}'), entry('package/bin/opencode.exe', 'x'.repeat(700)));
    expect(extractFile(archive, 'opencode.exe')?.toString()).toBe('x'.repeat(700));
    expect(extractFile(archive, 'missing.exe')).toBeNull();
  });

  it('refuses a file that is cut short', () => {
    expect(() => extractFile(pack(entry('package/opencode.exe', 'short', 999_999)), 'opencode.exe')).toThrow('cut short');
  });
});
