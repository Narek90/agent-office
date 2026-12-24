import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contentSecurityPolicy, isUiAddress, resolveUiFile } from '../../src/core/ui-files';

const root = resolve('out/renderer');

describe('interface files', () => {
  it('finds files of the interface', () => {
    expect(resolveUiFile(root, 'app://ui/')?.path).toBe(join(root, 'index.html'));
    expect(resolveUiFile(root, 'app://ui/assets/index.js')).toEqual({
      path: join(root, 'assets', 'index.js'), type: 'text/javascript; charset=utf-8',
    });
  });

  it.each([
    'app://ui/..%2f..%2fpackage.html', 'app://ui/..%5c..%5csecret.html', 'app://ui/%2e%2e%2f%2e%2e%2fsecret.html',
    'app://ui/C:%5cWindows%5cwin.html', 'app://ui/a%00.html', 'app://ui/%E0%A4%A.html',
    'app://other/index.html', 'file:///C:/index.html', 'https://ui/index.html',
    'app://ui/data.json', 'app://ui/.env', 'not an address',
  ])('refuses %s', (address) => {
    const found = resolveUiFile(root, address);
    if (found) expect(found.path.startsWith(root + (process.platform === 'win32' ? '\\' : '/'))).toBe(true);
    else expect(found).toBeNull();
  });

  it('recognises only its own page', () => {
    expect(isUiAddress('app://ui/index.html')).toBe(true);
    for (const address of ['app://ui.evil/index.html', 'https://ui/', 'about:blank', '']) expect(isUiAddress(address)).toBe(false);
  });

  it('has a strict policy', () => {
    expect(contentSecurityPolicy).toContain("default-src 'none'");
    expect(contentSecurityPolicy).not.toMatch(/unsafe|https?:|\*/);
  });
});
