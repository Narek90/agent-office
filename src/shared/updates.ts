/** "off" is a copy that was started from the source code: it has nothing to update. */
export type UpdateState =
  /** "failed": no way to GitHub. "unavailable": GitHub has answered, but there was no usable version. */
  | { kind: 'off' | 'idle' | 'checking' | 'latest' | 'failed' | 'unavailable' }
  | { kind: 'downloading' | 'ready'; version: string };
