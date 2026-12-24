import { extname, isAbsolute, relative, resolve } from 'node:path';

export const UI_ORIGIN = 'app://ui';

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

export const contentSecurityPolicy = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

/** Maps an app:// address to a file inside the UI folder, or null if it is not one of ours. */
export function resolveUiFile(root: string, address: string): { path: string; type: string } | null {
  let pathname: string;
  try {
    const url = new URL(address);
    if (url.protocol !== 'app:' || url.host !== 'ui') return null;
    pathname = decodeURIComponent(url.pathname);
  } catch {
    return null;
  }
  if (pathname.includes('\0')) return null;
  const path = resolve(root, `.${pathname === '/' ? '/index.html' : pathname}`);
  const inside = relative(root, path);
  if (inside === '' || inside.startsWith('..') || isAbsolute(inside)) return null;
  const type = types[extname(path).toLowerCase()];
  return type === undefined ? null : { path, type };
}

/** Only our own page may talk to the main process. */
export function isUiAddress(address: string): boolean {
  return address === UI_ORIGIN || address.startsWith(`${UI_ORIGIN}/`);
}
