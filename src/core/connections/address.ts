import { ConnectionProblem } from './http';

const local = new Set(['127.0.0.1', 'localhost', '[::1]']);

/** Turns what a person typed or copied into the address of the service, or explains what is wrong. */
export function cleanAddress(typed: string): string {
  const value = typed.trim();
  const isLocal = /^(localhost|127\.0\.0\.1|\[::1\])(?=[:/]|$)/i.test(value);
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(value) ? value : `${isLocal ? 'http' : 'https'}://${value}`);
  } catch {
    throw new ConnectionProblem('address-format');
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new ConnectionProblem('address-format');
  // Without https anybody on the way could read the key.
  if (url.protocol === 'http:' && !local.has(url.hostname)) throw new ConnectionProblem('address-insecure');
  if (!local.has(url.hostname) && !url.hostname.includes('.')) throw new ConnectionProblem('address-format');
  const path = url.pathname.replace(/\/+$/, '').replace(/\/(chat\/completions|models)$/, '').replace(/\/+$/, '');
  return url.origin + path;
}
