/** "off" is a copy that was started from the source code: it has nothing to update. */
export type UpdateState =
  | { kind: 'off' | 'idle' | 'checking' | 'latest' | 'failed' }
  | { kind: 'downloading' | 'ready'; version: string };
