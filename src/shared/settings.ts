/** "system" follows Windows. */
export const themes = ['light', 'dark', 'system'] as const;
export type Theme = (typeof themes)[number];
export const isTheme = (value: unknown): value is Theme => (themes as readonly unknown[]).includes(value);

/** What a task may tell the person when they are not looking at the window. */
export const newsKinds = ['waiting', 'done', 'error', 'limit'] as const;
export type NewsKind = (typeof newsKinds)[number];
export type Notifications = Record<NewsKind, boolean>;

/** Anything that is not clearly "off" is on: a missed question would stop the work. */
export function readNotifications(value: unknown): Notifications {
  const saved = (typeof value === 'object' && value !== null ? value : {}) as Partial<Record<NewsKind, unknown>>;
  return { waiting: saved.waiting !== false, done: saved.done !== false, error: saved.error !== false, limit: saved.limit !== false };
}
